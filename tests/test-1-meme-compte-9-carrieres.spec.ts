import { expect, Page, test } from '@playwright/test';

const EOPPS_URL = 'https://test.eopps.fr/#/login';

const COMPTE = process.env.EOPPS_USER ?? 'RGCUENVC2_1';
const MOT_DE_PASSE = process.env.EOPPS_PASSWORD;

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

type Assure = (typeof ASSURES)[number];
type CarriereOuverte = {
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

async function connecterEtOuvrirConsultation(page: Page): Promise<void> {
    if (!MOT_DE_PASSE) {
        throw new Error(
            'La variable EOPPS_PASSWORD doit Ãªtre dÃ©finie avant le lancement.',
        );
    }

    await page.goto(EOPPS_URL);
    await page
        .getByRole('textbox', { name: 'Enter your username' })
        .fill(COMPTE);
    await page
        .getByRole('textbox', { name: 'Enter your password' })
        .fill(MOT_DE_PASSE);
    await page.getByRole('button', { name: 'Confirm' }).click();

    const consultation = page.getByText('Consultation RGCU C2').first();
    await expect(consultation).toBeVisible({ timeout: 30_000 });
    await consultation.click();

    const iframe = page
        .locator('iframe[name="iframeApp"]')
        .contentFrame();

    await expect(iframe.locator('#nir')).toBeVisible({ timeout: 30_000 });
}

async function ouvrirCarriere(
    page: Page,
    assure: Assure,
    premiereRecherche: boolean,
): Promise<Page> {
    const iframe = page
        .locator('iframe[name="iframeApp"]')
        .contentFrame();

    if (!premiereRecherche) {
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

    const popupPromise = page.waitForEvent('popup');
    await lienF8.click();
    const pageF8 = await popupPromise;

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
    expect(nirAffiche!.replace(/\s/g, '')).toBe(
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
        `${assure.nom} vÃ©rifiÃ© avec le NIR ${assure.nir}`,
    );
}

async function actionsSupplementaires(
    pageF8: Page,
    assure: Assure,
): Promise<void> {
    await pageF8.bringToFront();

    await pageF8.locator('#TST_btnElementsSupprimes').click();
    console.log(
        `Ã‰lÃ©ments supprimÃ©s ouverts pour ${assure.nom}`,
    );

    // Le bouton Analyse carriÃ¨re sert ici de preuve stable que la navigation
    // vers Ã‰lÃ©ments supprimÃ©s a abouti et que l'Ã©cran reste utilisable.
    const boutonAnalyseCarriere = pageF8.locator(
        '#TST_btnAnalyseCarriere',
    );
    await expect(boutonAnalyseCarriere).toBeVisible({ timeout: 30_000 });
    await boutonAnalyseCarriere.click();

    const boutonFermer = pageF8.getByRole('button', {
        name: 'Fermer',
        exact: true,
    });

    await expect(boutonFermer).toBeVisible({ timeout: 30_000 });
    console.log(
        `Analyse carriÃ¨re ouverte pour ${assure.nom}`,
    );

    await boutonFermer.click();
    await verifierAssure(pageF8, assure);

    console.log(
        `${assure.nom} toujours associÃ© au NIR ${assure.nir}`,
    );
}

test(
    'Test 1 - mÃªme compte - consultation et contrÃ´le de 9 carriÃ¨res',
    async ({ page }) => {
        test.setTimeout(10 * 60 * 1000);

        await connecterEtOuvrirConsultation(page);

        const carrieres: CarriereOuverte[] = [];

        for (const [index, assure] of ASSURES.entries()) {
            const pageF8 = await ouvrirCarriere(
                page,
                assure,
                index === 0,
            );
            carrieres.push({ assure, page: pageF8 });
        }

        expect(carrieres).toHaveLength(ASSURES.length);
        expect(
            new Set(
                carrieres.map(({ page: pageF8 }) => pageF8),
            ).size,
        ).toBe(ASSURES.length);

        console.log('PremiÃ¨re vÃ©rification des 9 carriÃ¨res');

        for (const { assure, page: pageF8 } of carrieres) {
            await verifierAssure(pageF8, assure);
        }

        const assuresAvecElementsSupprimes = [
            ASSURES[2], // LAURIER
            ASSURES[4], // BRUGEROLLE
        ];

        console.log('Navigation sur LAURIER et BRUGEROLLE');

        for (const assureCible of assuresAvecElementsSupprimes) {
            const carriere = carrieres.find(
                ({ assure }) => assure.nir === assureCible.nir,
            );

            if (!carriere) {
                throw new Error(
                    `CarriÃ¨re de ${assureCible.nom} introuvable`,
                );
            }

            await actionsSupplementaires(
                carriere.page,
                carriere.assure,
            );
        }

        console.log('DeuxiÃ¨me vÃ©rification des 9 carriÃ¨res');

        for (const { assure, page: pageF8 } of carrieres) {
            await verifierAssure(pageF8, assure);
        }

        const heureReleve = heureParisPrecise();
        console.log(
            `RELEVÃ‰ APPDYNAMICS - HEURE DE PARIS : ${heureReleve}`,
        );
        console.log(
            'Relever maintenant la mÃ©moire des deux serveurs dans AppDynamics.',
        );

        await carrieres[0].page.pause();

        console.log(
            'Test 1 terminÃ© aprÃ¨s le relevÃ© AppDynamics.',
        );
    },
);

