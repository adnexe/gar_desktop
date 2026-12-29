export type ModePaiement = 'especes' | 'mobile_money';

/** Ce qui peut se payer par mobile money. */
export type ModulePaiement = 'ticket' | 'bagage' | 'courrier' | 'courrier_international';

export const libelleModePaiement = (mode?: ModePaiement) => (mode === 'mobile_money' ? 'Mobile money' : 'Espèces');
