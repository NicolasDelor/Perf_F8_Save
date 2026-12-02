import { Browser, BrowserContext, expect, Page, test } from '@playwright/test';

const EOPPS_URL = 'https://test.eopps.fr/#/login';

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
    { nir: '1550249007066', nom: 'ANDIVEAU', selecteurNom: 'cell' },
    { nir: '2540602173246', nom: 'TARDIEUX', selecteurNom: 'cell' },
    { nir: '2570186165022', nom: 'LAURIER', selecteurNom: 'cell' },
    { nir: '2820174243054', nom: 'JOUAJOUA', selecteurNom: 'cell' },
    { nir: '1780113055835', nom: 'BRUGEROLLE', selecteurNom: 'row' },
    { nir: '2560322162081', nom: 'LE BECHEC', selecteurNom: 'cell' },
    { nir: '2250399216166', nom: 'JULIA', selecteurNom: 'cell' },
    { nir: '1471159122004', nom: 'BOISSIER', selecteurNom: 'cell' },
    { nir: '2440247065004', nom: 'JEAN', selecteurNom: 'cell' },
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
    await portail
        .getByRole('textbox', { name: 'Enter your username' })
        .fill(compte.user);
    await portail
        .getByRole('textbox', { name: 'Enter your password' })
        .fill(compte.password);
    await portail.getByRole('button', { name: 'Confirm' }).click();

    const consultation = portail.getByText('Consultation RGCU C2').first();
    await expect(consultation).toBeVisible({ timeout: 30_000 });
    await consultation.click();

    const iframe = portail
        .locator('iframe[name="iframeApp"]')
        .contentFrame();

    await expect(iframe.locator('#nir')).toBeVisible({ timeout: 30_000 });

    return {
        contexte,
        portail,
        premiereRecherche: true,
    };
}

async function ouvrirCarriere(
    session: SessionTechnicien,
    assure: Assure,
): Promise<Page> {
    const iframe = session.portail
        .locator('iframe[name="iframeApp"]')
        .contentFrame();

    if (!session.premiereRecherche) {
        await iframe
            .getByRole('link', { name: 'Rechercher un nouvel individu' })
            .click();
    }

    await iframe.locator('#nir').fill(assure.nir);
    await iframe.locator('#nom').fill(assure.nom);
    await iframe
        .getByRole('button', { name: 'VÃ©rifier', exact: true })
        .click();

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

async function verifierAssure(
    pageF8: Page,
    assure: Assure,
): Promise<void> {
    await pageF8.bringToFront();

    expect(pageF8.isClosed()).toBe(false);
    await expect(pageF8).not.toHaveURL(/about:blank/);

    const valueNir = pageF8.locator('#valueNir');
    await expect(valueNir).toBeVisible({ timeout: 30_000 });

    const nirAffiche = await valueNir.textContent();
    expect(nirAffiche).not.toBeNull();
    expect(nirAffiche!.replace(/\s/g, '')).toContain(
        assure.nir.replace(/\s/g, ''),
    );

    const nom = assure.selecteurNom === 'row'
        ? pageF8
            .getByRole('row', {
                name: `Nom de famille : ${assure.nom}`,
                exact: true,
            })
            .locator('span')
        : pageF8
            .getByRole('cell', {
                name: assure.nom,
                exact: true,
            })
            .locator('span');

    await expect(nom).toBeVisible({ timeout: 30_000 });

    console.log(
        `[${heureParisPrecise()}] ${assure.nom} vÃ©rifiÃ© avec le NIR ${assure.nir}`,
    );
}

async function actionsSupplementaires(
    pageF8: Page,
    assure: Assure,
): Promise<void> {
    await pageF8.bringToFront();

    await pageF8.locator('#TST_btnElementsSupprimes').click();
    console.log(
        `[${heureParisPrecise()}] Ã‰lÃ©ments supprimÃ©s ouverts pour ${assure.nom}`,
    );

    await pageF8.locator('#TST_btnAnalyseCarriere').click();

    const boutonFermer = pageF8.getByRole('button', {
        name: 'Fermer',
        exact: true,
    });

    await expect(boutonFermer).toBeVisible({ timeout: 30_000 });
    console.log(
        `[${heureParisPrecise()}] Analyse carriÃ¨re ouverte pour ${assure.nom}`,
    );

    await boutonFermer.click();
    await verifierAssure(pageF8, assure);
}

async function ouvrirLesDixHuitCarrieres(
    sessionA: SessionTechnicien,
    sessionB: SessionTechnicien,
): Promise<CarriereOuverte[]> {
    const carrieres: CarriereOuverte[] = [];

    for (const assure of ASSURES) {
        const [pageA, pageB] = await Promise.all([
            ouvrirCarriere(sessionA, assure),
            ouvrirCarriere(sessionB, assure),
        ]);

        carrieres.push(
            { compte: 'A', assure, page: pageA },
            { compte: 'B', assure, page: pageB },
        );
    }

    carrieres.sort((a, b) => {
        const ordreAssure = ASSURES.indexOf(a.assure) - ASSURES.indexOf(b.assure);
        if (ordreAssure !== 0) {
            return ordreAssure;
        }
        return a.compte.localeCompare(b.compte);
    });

    return carrieres;
}

test(
    'Test 2 - deux comptes techniciens - chacun consulte les 9 carriÃ¨res',
    async ({ browser }) => {
        test.setTimeout(10 * 60 * 1000);

        const sessions: Partial<Record<CleCompte, SessionTechnicien>> = {};

        try {
            const [sessionA, sessionB] = await Promise.all([
                creerSession(browser, 'A'),
                creerSession(browser, 'B'),
            ]);

            sessions.A = sessionA;
            sessions.B = sessionB;

            const carrieres = await ouvrirLesDixHuitCarrieres(
                sessionA,
                sessionB,
            );

            expect(carrieres).toHaveLength(ASSURES.length * 2);
            expect(new Set(carrieres.map(({ page }) => page)).size)
                .toBe(ASSURES.length * 2);

            console.log('PremiÃ¨re vÃ©rification des 18 onglets : 9 carriÃ¨res par compte');

            for (const { compte, assure, page: pageF8 } of carrieres) {
                await verifierAssure(pageF8, assure);
                console.log(
                    `[Compte ${compte}] ${assure.nom} vÃ©rifiÃ©`,
                );
            }

            const nirsAvecElementsSupprimes = new Set([
                ASSURES[2].nir, // LAURIER
                ASSURES[4].nir, // BRUGEROLLE
            ]);

            const carrieresAvecElementsSupprimes = carrieres.filter(
                ({ assure }) => nirsAvecElementsSupprimes.has(assure.nir),
            );

            expect(carrieresAvecElementsSupprimes).toHaveLength(4);
            console.log(
                'Navigation LAURIER et BRUGEROLLE pour les comptes A et B',
            );

            for (const { compte, assure, page: pageF8 } of carrieresAvecElementsSupprimes) {
                await actionsSupplementaires(pageF8, assure);
                console.log(
                    `[Compte ${compte}] ${assure.nom} : navigation terminÃ©e`,
                );
            }

            console.log('DeuxiÃ¨me vÃ©rification des 18 onglets');

            for (const { compte, assure, page: pageF8 } of carrieres) {
                await verifierAssure(pageF8, assure);
                console.log(
                    `[Compte ${compte}] ${assure.nom} toujours correct`,
                );
            }

            const heureReleve = heureParisPrecise();
            console.log(
                `RELEVÃ‰ APPDYNAMICS - HEURE DE PARIS : ${heureReleve}`,
            );
            console.log(
                'Relever maintenant la mÃ©moire des deux serveurs dans AppDynamics.',
            );

            await carrieres[0].page.pause();

            console.log('Test 2 terminÃ© : chaque compte a contrÃ´lÃ© les 9 assurÃ©s.');
        } finally {
            await Promise.allSettled(
                Object.values(sessions).map((session) =>
                    session!.contexte.close(),
                ),
            );
        }
    },
);

