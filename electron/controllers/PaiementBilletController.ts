import { paiementBilletService as service, repondre, type DemandeAPayer, type ModulePaiement } from '../services/PaiementBilletService';

export const PaiementBilletController = {
    lancer: (demande: DemandeAPayer, telephone: string, module?: ModulePaiement) => repondre(() => service.lancer(demande, telephone, module)),
    statut: (uuid: string) => repondre(() => service.statut(uuid)),
    annuler: (uuid: string, module?: ModulePaiement) => repondre(() => service.annuler(uuid, module)),
    enAttente: (userId: number, module?: ModulePaiement) => repondre(() => service.enAttente(userId, module)),
    recu: (uuid: string) => repondre(() => service.recu(uuid)),
};
