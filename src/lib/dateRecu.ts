/** « 2026-12-29T22:00:00 » → « 29/12/2026 22:00 », le format des reçus à l'enregistrement. */
export const dateHeureRecu = (iso: string) => iso.replace(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2}).*$/, '$3/$2/$1 $4');
