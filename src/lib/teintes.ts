// Teinte de chaque « app » (charte Adnexe) : icône oklch(0.5 0.15 H), fond oklch(0.95 0.035 H).
// `null` = neutre (Paramètres).
export type IdApp =
    | 'dashboard' | 'tickets' | 'bagages' | 'courrier' | 'intl' | 'voyages' | 'tarifs'
    | 'vehicules' | 'chauffeurs' | 'convois' | 'agents' | 'historique' | 'parametres' | 'versement';

export const TEINTES: Record<IdApp, number | null> = {
    dashboard: 275,
    tickets: 250,
    bagages: 300,
    courrier: 35,
    intl: 195,
    voyages: 150,
    tarifs: 80,
    vehicules: 230,
    chauffeurs: 170,
    convois: 110,
    agents: 335,
    historique: 60,
    versement: 135,
    parametres: null,
};

export const ICONES: Record<IdApp, string> = {
    dashboard: 'home',
    tickets: 'confirmation_number',
    bagages: 'luggage',
    courrier: 'mail',
    intl: 'public',
    voyages: 'directions_bus',
    tarifs: 'sell',
    vehicules: 'airport_shuttle',
    chauffeurs: 'badge',
    convois: 'commute',
    agents: 'group',
    historique: 'history',
    versement: 'payments',
    parametres: 'settings',
};

export const couleurApp = (id: IdApp): string => {
    const h = TEINTES[id];
    return h == null ? 'oklch(0.25 0 0)' : `oklch(0.5 0.15 ${h})`;
};
export const fondApp = (id: IdApp): string => {
    const h = TEINTES[id];
    return h == null ? 'oklch(0.955 0 0)' : `oklch(0.95 0.035 ${h})`;
};
// Texte de la note sous un chiffre (ex. « 1 182 000 FCFA ») : même teinte, un peu plus sombre.
export const noteApp = (id: IdApp): string => {
    const h = TEINTES[id];
    return h == null ? 'oklch(0.48 0 0)' : `oklch(0.5 0.15 ${h})`;
};
