// Salutation selon l'heure de la journée.
export function choisirSalutation(): string {
    return new Date().getHours() < 18 ? 'Bonjour' : 'Bonsoir';
}
