import { Browser, BrowserContext, expect, Page, test } from '@playwright/test';

const EOPPS_URL = 'https://test.eopps.fr/#/login';
const DELAI_CONTROLE_SESSION_VISIBLE_MS = 12 * 60 * 1000;
const DELAI_CONTROLE_FINAL_MS = 18 * 60 * 1000;

const COMPTES = {
    A: {
        user: process.env.EOPPS_USER_A ?? 'RGCUENVC2_1',
        password: process.env.EOPPS_PASSWORD_A,
    },
    B: {
        user: process.env.EOPPS_USER_B ?? 'RGCUENVC2_2',
        password: process.env.EOPPS_PASSWORD_B,
    },
} as const;

const ASSURES = [
    { nir: '1550249007066', nom: 'ANDIVEAU', selecteurNom: 'cell', compte: 'A' },
    { nir: '2540602173246', nom: 'TARDIEUX', selecteurNom: 'cell', compte: 'B' },
    { nir: '2570186165022', nom: 'LAURIER', selecteurNom: 'cell', compte: 'A' },
    { nir: '2820174243054', nom: 'JOUAJOUA', selecteurNom: 'cell', compte: 'B' },
    { nir: '1780113055835', nom: 'BRUGEROLLE', selecteurNom: 'row', compte: 'A' },
    { nir: '2560322162081', nom: 'LE BECHEC', selecteurNom: 'cell', compte: 'B' },
    { nir: '2250399216166', nom: 'JULIA', selecteurNom: 'cell', compte: 'A' },
    { nir: '1471159122004', nom: 'BOISSIER', selecteurNom: 'cell', compte: 'B' },
    { nir: '2440247065004', nom: 'JEAN', selecteurNom: 'cell', compte: 'A' },
] as const;

type CleCompte = keyof typeof COMPTES;
type Assure = (typeof ASSURES)[number];
type SessionTechnicien = {
    contexte: BrowserContext;
    portail: Page;
    premiereRecherche: boolean;
};
type CarriereOuverte = {
    compte: CleCompte;
    assure: Assure;
    page: Page;
};

function heureParisPrecise(): string {
    return new Intl.DateTimeFormat('fr-FR', {
        timeZone: 'Europe/Paris',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        fractionalSecondDigits: 3,
        hour12: false,
    }).format(new Date());
}

async function creerSession(
    browser: Browser,
    cleCompte: CleCompte,
): Promise<SessionTechnicien> {
    const contexte = await browser.newContext();
    const portail = await contexte.newPage();
    const compte = COMPTES[cleCompte];

    await portail.goto(EOPPS_URL);
    await portail.getByRole('textbox', { name: 'Enter your username' }).fill(compte.user);
    await portail.getByRole('textbox', { name: 'Enter your password' }).fill(compte.password);
    await portail.getByRole('button', { name: 'Confirm' }).click();

    const consultation = portail.getByText('Consultation RGCU C2').first();
    await expect(consultation).toBeVisible({ timeout: 30_000 });
    await consultation.click();

    const iframe = portail.locator('iframe[name="iframeApp"]').contentFrame();
    await expect(iframe.locator('#nir')).toBeVisible({ timeout: 30_000 });

    return { contexte, portail, premiereRecherche: true };
}

async function ouvrirCarriere(
    session: SessionTechnicien,
    assure: Assure,
): Promise<Page> {
    const iframe = session.portail.locator('iframe[name="iframeApp"]').contentFrame();

    if (!session.premiereRecherche) {
        await iframe.getByRole('link', { name: 'Rechercher un nouvel individu' }).click();
    }

    await iframe.locator('#nir').fill(assure.nir);
    await iframe.locator('#nom').fill(assure.nom);
    await iframe.getByRole('button', { name: 'VÃ©rifier', exact: true }).click();

    const lienF8 = iframe.getByRole('link', { name: 'F8_C2' });
    await expect(lienF8).toBeVisible({ timeout: 30_000 });

    const popupPromise = session.portail.waitForEvent('popup');
    await lienF8.click();
    const pageF8 = await popupPromise;

    session.premiereRecherche = false;
    await pageF8.waitForLoadState('domcontentloaded');
    await expect(pageF8).not.toHaveURL(/about:blank/, { timeout: 30_000 });

    return pageF8;
}

async function verifierAssure(pageF8: Page, assure: Assure): Promise<void> {
    await pageF8.bringToFront();
    expect(pageF8.isClosed()).toBe(false);

    const valueNir = pageF8.locator('#valueNir');
    await expect(valueNir).toBeVisible({ timeout: 30_000 });

    const nirAffiche = await valueNir.textContent();
    expect(nirAffiche).not.toBeNull();
    expect(nirAffiche!.replace(/\s/g, '')).toContain(
        assure.nir.replace(/\s/g, ''),
    );

    const nom = assure.selecteurNom === 'row'
        ? pageF8.getByRole('row', {
            name: `Nom de famille : ${assure.nom}`,
            exact: true,
        }).locator('span')
        : pageF8.getByRole('cell', {
            name: assure.nom,
            exact: true,
        }).locator('span');

    await expect(nom).toBeVisible({ timeout: 30_000 });
}

async function actionsSupplementaires(
    pageF8: Page,
    assure: Assure,
): Promise<void> {
    await pageF8.bringToFront();
    await pageF8.locator('#TST_btnElementsSupprimes').click();
    await pageF8.locator('#TST_btnAnalyseCarriere').click();

    const fermer = pageF8.getByRole('button', { name: 'Fermer', exact: true });
    await expect(fermer).toBeVisible({ timeout: 30_000 });
    await fermer.click();

    await verifierAssure(pageF8, assure);
}

async function ouvrirLesNeufCarrieres(
    sessionA: SessionTechnicien,
    sessionB: SessionTechnicien,
): Promise<CarriereOuverte[]> {
    const carrieres: CarriereOuverte[] = [];

    for (const assure of ASSURES) {
        const session = assure.compte === 'A' ? sessionA : sessionB;
        const pageF8 = await ouvrirCarriere(session, assure);

        carrieres.push({
            compte: assure.compte,
            assure,
            page: pageF8,
        });
    }

    return carrieres;
}

async function releverTexteEcran(
    carriere: CarriereOuverte,
    libelle: string,
): Promise<string> {
    const texte = (await carriere.page.locator('body').innerText()).trim();

    console.log(
        `[${heureParisPrecise()}] [Compte ${carriere.compte}] ` +
        `${carriere.assure.nom} - ${libelle}`,
    );
    console.log(texte);

    return texte;
}

test(
    'Test 2A - un onglet visible sans action et 8 onglets inactifs',
    async ({ browser }) => {
        test.setTimeout(30 * 60 * 1000);
        const sessions: Partial<Record<CleCompte, SessionTechnicien>> = {};

        try {
            const [sessionA, sessionB] = await Promise.all([
                creerSession(browser, 'A'),
                creerSession(browser, 'B'),
            ]);

            sessions.A = sessionA;
            sessions.B = sessionB;

            const carrieres = await ouvrirLesNeufCarrieres(sessionA, sessionB);

            expect(carrieres).toHaveLength(9);
            expect(new Set(carrieres.map(({ page }) => page)).size).toBe(9);

            console.log('PremiÃ¨re vÃ©rification des 9 onglets');
            for (const { compte, assure, page: pageF8 } of carrieres) {
                await verifierAssure(pageF8, assure);
                console.log(`[Compte ${compte}] ${assure.nom} vÃ©rifiÃ©`);
            }

            const nirsAvecElementsSupprimes = new Set([
                ASSURES[2].nir,
                ASSURES[4].nir,
            ]);

            const carrieresAvecElementsSupprimes = carrieres.filter(
                ({ assure }) => nirsAvecElementsSupprimes.has(assure.nir),
            );

            expect(carrieresAvecElementsSupprimes).toHaveLength(2);

            for (const { assure, page: pageF8 } of carrieresAvecElementsSupprimes) {
                await actionsSupplementaires(pageF8, assure);
            }

            console.log('DeuxiÃ¨me vÃ©rification des 9 onglets');
            for (const { compte, assure, page: pageF8 } of carrieres) {
                await verifierAssure(pageF8, assure);
                console.log(`[Compte ${compte}] ${assure.nom} toujours correct`);
            }

            const carriereVisible = carrieres.find(
                ({ assure }) => assure.nom === 'LAURIER',
            );

            if (!carriereVisible) {
                throw new Error('CarriÃ¨re LAURIER introuvable.');
            }

            await carriereVisible.page.bringToFront();
            await verifierAssure(carriereVisible.page, carriereVisible.assure);

            const debutInactivite = Date.now();
            console.log(
                `[${heureParisPrecise()}] DÃ©but 2A : LAURIER visible sans action, ` +
                '8 onglets F8 en arriÃ¨re-plan.',
            );

            await carriereVisible.page.waitForTimeout(
                DELAI_CONTROLE_SESSION_VISIBLE_MS,
            );

            const texteVisible12Minutes = await releverTexteEcran(
                carriereVisible,
                'contrÃ´le vers 12 minutes',
            );

            expect(texteVisible12Minutes).toMatch(
                /session.{0,60}(Ã©chue|expirÃ©e|expirÃ©)|dÃ©connexion/i,
            );

            const attenteRestante = Math.max(
                0,
                DELAI_CONTROLE_FINAL_MS - (Date.now() - debutInactivite),
            );

            await carriereVisible.page.waitForTimeout(attenteRestante);

            console.log(`[${heureParisPrecise()}] ContrÃ´le final Ã  18 minutes.`);

            const texteVisible18Minutes = await releverTexteEcran(
                carriereVisible,
                'onglet restÃ© visible',
            );

            expect(texteVisible18Minutes).toMatch(
                /session.{0,60}(Ã©chue|expirÃ©e|expirÃ©)|dÃ©connexion/i,
            );

            for (const carriere of carrieres) {
                if (carriere.page === carriereVisible.page) {
                    continue;
                }

                await carriere.page.bringToFront();
                const texteInactif = await releverTexteEcran(
                    carriere,
                    'onglet restÃ© inactif',
                );

                expect(texteInactif).toMatch(
                    /inactivit[eÃ©].{0,60}prolong[eÃ©]e|session.{0,60}(Ã©chue|expirÃ©e|expirÃ©)|dÃ©connexion/i,
                );
            }

            console.log(
                `[${heureParisPrecise()}] RELEVÃ‰ APPDYNAMICS Ã€ EFFECTUER MAINTENANT.`,
            );
            await carriereVisible.page.pause();
        } finally {
            await Promise.allSettled(
                Object.values(sessions).map((session) =>
                    session!.contexte.close(),
                ),
            );
        }
    },
);

