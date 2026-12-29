import { contextBridge, ipcRenderer } from 'electron';

const api = {
    config: {
        estConfiguree: () => ipcRenderer.invoke('config:estConfiguree'),
        adresseAdmin: () => ipcRenderer.invoke('config:adresseAdmin'),
        enregistrerAdresseAdmin: (url: string) => ipcRenderer.invoke('config:enregistrerAdresseAdmin', url),
        agenceActuelle: () => ipcRenderer.invoke('config:agenceActuelle'),
        compagnieActuelle: () => ipcRenderer.invoke('config:compagnieActuelle'),
        licenceActuelle: () => ipcRenderer.invoke('config:licenceActuelle'),
        reclamerLicence: (reference: string, appareil: string, codePoste?: string | null) => ipcRenderer.invoke('config:reclamerLicence', reference, appareil, codePoste),
        verifierLicence: () => ipcRenderer.invoke('config:verifierLicence'),
        configurer: (reference: string, appareil: string, codePoste?: string | null) => ipcRenderer.invoke('config:configurer', reference, appareil, codePoste),
        actualiser: () => ipcRenderer.invoke('config:actualiser'),
        synchroniserMaintenant: () => ipcRenderer.invoke('config:synchroniserMaintenant'),
        synchroEtat: () => ipcRenderer.invoke('config:synchroEtat'),
        definirSynchro: (params: { active: boolean; acteurUserId: number }) => ipcRenderer.invoke('config:definirSynchro', params),
        navigationMode: () => ipcRenderer.invoke('config:navigationMode'),
        definirNavigationMode: (mode: string) => ipcRenderer.invoke('config:definirNavigationMode', mode),
        recupererDepuisAdmin: (params: { section: string; date: string; userId: number; password: string }) => ipcRenderer.invoke('config:recupererDepuisAdmin', params),
        ticketsRecuperes: (params: { date: string; userId: number; voyageId?: number | null }) => ipcRenderer.invoke('config:ticketsRecuperes', params),
        envoisRefuses: () => ipcRenderer.invoke('config:envoisRefuses'),
        relancerEnvoisRefuses: (id?: number | null) => ipcRenderer.invoke('config:relancerEnvoisRefuses', id ?? null),
        reseauLocal: () => ipcRenderer.invoke('config:reseauLocal'),
        calibrationImpression: () => ipcRenderer.invoke('config:calibrationImpression'),
        enregistrerCalibrationImpression: (params: unknown) => ipcRenderer.invoke('config:enregistrerCalibrationImpression', params),
        relancerServeurLocal: () => ipcRenderer.invoke('config:relancerServeurLocal'),
        configurerReseauLocal: (params: unknown) => ipcRenderer.invoke('config:configurerReseauLocal', params),
        testerReseauLocal: (serveurUrl: string, secret: string) => ipcRenderer.invoke('config:testerReseauLocal', serveurUrl, secret),
        actualiserVoyagesServeurLocal: (agenceId: number, date?: string | null) => ipcRenderer.invoke('config:actualiserVoyagesServeurLocal', agenceId, date),
        nettoyerDonneesTest: (acteurUserId: number) => ipcRenderer.invoke('config:nettoyerDonneesTest', acteurUserId),
        resetComplet: (acteurUserId: number) => ipcRenderer.invoke('config:resetComplet', acteurUserId),
    },
    auth: {
        profil: () => ipcRenderer.invoke('auth:profil'),
        modifierMotDePasse: (params: { currentPassword: string; password: string; confirmation: string }) => ipcRenderer.invoke('auth:modifierMotDePasse', params),
        presenceSession: (active: boolean) => ipcRenderer.invoke('auth:presenceSession', active),
        connecter: (identifiant: string, motDePasse: string) => ipcRenderer.invoke('auth:connecter', identifiant, motDePasse),
        verifierSession: (userId: number) => ipcRenderer.invoke('auth:verifierSession', userId),
    },
    agents: {
        lister: (agenceId: number) => ipcRenderer.invoke('agents:lister', agenceId),
        desactiver: (agentUuid: string, acteurUserId: number) => ipcRenderer.invoke('agents:desactiver', agentUuid, acteurUserId),
        reactiver: (agentUuid: string, acteurUserId: number) => ipcRenderer.invoke('agents:reactiver', agentUuid, acteurUserId),
        supprimerLocalement: (agentUuid: string, acteurUserId: number) => ipcRenderer.invoke('agents:supprimerLocalement', agentUuid, acteurUserId),
    },
    referentiel: {
        villes: () => ipcRenderer.invoke('referentiel:villes'),
        pays: () => ipcRenderer.invoke('referentiel:pays'),
        villesParPays: (paysId: number) => ipcRenderer.invoke('referentiel:villesParPays', paysId),
        agencesParVille: (villeId: number) => ipcRenderer.invoke('referentiel:agencesParVille', villeId),
        voyagesDeAgence: (agenceId: number) => ipcRenderer.invoke('referentiel:voyagesDeAgence', agenceId),
        tarifsAgence: (agenceId: number) => ipcRenderer.invoke('referentiel:tarifsAgence', agenceId),
        chauffeurs: () => ipcRenderer.invoke('referentiel:chauffeurs'),
        vehicules: () => ipcRenderer.invoke('referentiel:vehicules'),
    },
    vente: {
        rechercherVoyages: (params: unknown) => ipcRenderer.invoke('vente:rechercherVoyages', params),
        rechercherClient: (telephone: string) => ipcRenderer.invoke('vente:rechercherClient', telephone),
        preparerNumero: () => ipcRenderer.invoke('vente:preparerNumero'),
        vendre: (demande: unknown) => ipcRenderer.invoke('vente:vendre', demande),
        confirmerImpression: (uuid: string) => ipcRenderer.invoke('vente:confirmerImpression', uuid),
        annulerImpression: (uuid: string, motif: string) => ipcRenderer.invoke('vente:annulerImpression', uuid, motif),
        ventesDuJour: (agenceId: number, date?: string, userId?: number | null) => ipcRenderer.invoke('vente:ventesDuJour', agenceId, date, userId),
        finDeCaisse: (agenceId: number, date?: string, userId?: number | null, voyageId?: number | null) => ipcRenderer.invoke('vente:finDeCaisse', agenceId, date, userId, voyageId),
        voyagesFinDeCaisse: (agenceId: number, date?: string) => ipcRenderer.invoke('vente:voyagesFinDeCaisse', agenceId, date),
    },
    paiement: {
        lancer: (demande: unknown, telephone: string, module?: string) => ipcRenderer.invoke('paiement:lancer', demande, telephone, module),
        statut: (uuid: string, module?: string) => ipcRenderer.invoke('paiement:statut', uuid, module),
        annuler: (uuid: string, module?: string) => ipcRenderer.invoke('paiement:annuler', uuid, module),
        enAttente: (userId: number, module?: string) => ipcRenderer.invoke('paiement:enAttente', userId, module),
        recu: (uuid: string) => ipcRenderer.invoke('paiement:recu', uuid),
    },
    impression: {
        imprimerTicket: (hauteurMm?: number) => ipcRenderer.invoke('impression:ticket', hauteurMm),
        imprimerRecu: (hauteurMm?: number) => ipcRenderer.invoke('impression:recu', hauteurMm),
        preparerPdf: (hauteurMm?: number) => ipcRenderer.invoke('impression:preparerPdf', hauteurMm),
        imprimerPdfPrepare: (id: string) => ipcRenderer.invoke('impression:imprimerPdfPrepare', id),
        supprimerPdfPrepare: (id: string) => ipcRenderer.invoke('impression:supprimerPdfPrepare', id),
        verifierDisponible: () => ipcRenderer.invoke('impression:verifierDisponible'),
        listerImprimantes: () => ipcRenderer.invoke('impression:listerImprimantes'),
        tester: () => ipcRenderer.invoke('impression:tester'),
    },
    bagage: {
        rechercherTicket: (code: string) => ipcRenderer.invoke('bagage:rechercherTicket', code),
        preparerNumero: (agenceId: number) => ipcRenderer.invoke('bagage:preparerNumero', agenceId),
        enregistrer: (demande: unknown) => ipcRenderer.invoke('bagage:enregistrer', demande),
        confirmerImpression: (uuid: string) => ipcRenderer.invoke('bagage:confirmerImpression', uuid),
        annulerImpression: (uuid: string, motif: string) => ipcRenderer.invoke('bagage:annulerImpression', uuid, motif),
        duJour: (agenceId: number, date?: string, userId?: number | null) => ipcRenderer.invoke('bagage:duJour', agenceId, date, userId),
        details: (uuid: string) => ipcRenderer.invoke('bagage:details', uuid),
        finDeCaisse: (agenceId: number, date?: string, voyageId?: number | null, userId?: number | null) => ipcRenderer.invoke('bagage:finDeCaisse', agenceId, date, voyageId, userId),
    },
    courrier: {
        preparerNumero: (agenceId: number) => ipcRenderer.invoke('courrier:preparerNumero', agenceId),
        enregistrer: (demande: unknown) => ipcRenderer.invoke('courrier:enregistrer', demande),
        confirmerImpression: (uuid: string) => ipcRenderer.invoke('courrier:confirmerImpression', uuid),
        annulerImpression: (uuid: string, motif: string) => ipcRenderer.invoke('courrier:annulerImpression', uuid, motif),
        duJour: (agenceId: number, date?: string, userId?: number | null) => ipcRenderer.invoke('courrier:duJour', agenceId, date, userId),
        details: (uuid: string) => ipcRenderer.invoke('courrier:details', uuid),
        finDeCaisse: (agenceId: number, date?: string, voyageId?: number | null, userId?: number | null) => ipcRenderer.invoke('courrier:finDeCaisse', agenceId, date, voyageId, userId),
    },
    lots: {
        lister: (params: unknown) => ipcRenderer.invoke('lots:lister', params),
        eligibles: (params: unknown) => ipcRenderer.invoke('lots:eligibles', params),
        creer: (params: unknown) => ipcRenderer.invoke('lots:creer', params),
        details: (uuid: string, userId: number) => ipcRenderer.invoke('lots:details', uuid, userId),
        changerStatut: (uuid: string, statut: string, userId: number) => ipcRenderer.invoke('lots:changerStatut', uuid, statut, userId),
        retirerElements: (params: unknown) => ipcRenderer.invoke('lots:retirerElements', params),
    },
    courrierInternational: {
        preparerNumero: (agenceId: number) => ipcRenderer.invoke('courrierInternational:preparerNumero', agenceId),
        enregistrer: (demande: unknown) => ipcRenderer.invoke('courrierInternational:enregistrer', demande),
        confirmerImpression: (uuid: string) => ipcRenderer.invoke('courrierInternational:confirmerImpression', uuid),
        annulerImpression: (uuid: string, motif: string) => ipcRenderer.invoke('courrierInternational:annulerImpression', uuid, motif),
        duJour: (agenceId: number, date?: string, userId?: number | null) => ipcRenderer.invoke('courrierInternational:duJour', agenceId, date, userId),
        details: (uuid: string) => ipcRenderer.invoke('courrierInternational:details', uuid),
        finDeCaisse: (agenceId: number, date?: string, userId?: number | null) => ipcRenderer.invoke('courrierInternational:finDeCaisse', agenceId, date, userId),
    },
    voyage: {
        formulaire: (agenceId: number) => ipcRenderer.invoke('voyage:formulaire', agenceId),
        creer: (donnees: unknown) => ipcRenderer.invoke('voyage:creer', donnees),
        details: (uuid: string) => ipcRenderer.invoke('voyage:details', uuid),
        modifier: (uuid: string, donnees: unknown) => ipcRenderer.invoke('voyage:modifier', uuid, donnees),
        liste: (agenceId: number, date?: string) => ipcRenderer.invoke('voyage:liste', agenceId, date),
    },
    convoi: {
        liste: (agenceId: number, date: string, userId: number) => ipcRenderer.invoke('convoi:liste', agenceId, date, userId),
        creer: (donnees: unknown) => ipcRenderer.invoke('convoi:creer', donnees),
    },
    versement: {
        situation: () => ipcRenderer.invoke('versement:situation'),
        consultation: () => ipcRenderer.invoke('versement:consultation'),
        payer: (demande: { dateVente: string; montant: number; moyen: string; voyageUuid?: string | null; montants?: Record<string, number> }) => ipcRenderer.invoke('versement:payer', demande),
        statut: (uuid: string) => ipcRenderer.invoke('versement:statut', uuid),
        abandonner: (uuid: string) => ipcRenderer.invoke('versement:abandonner', uuid),
        ouvrir: (adresse: string) => ipcRenderer.invoke('versement:ouvrir', adresse),
    },
    historique: {
        duJour: (agenceId: number, userId?: number | null) => ipcRenderer.invoke('historique:duJour', agenceId, userId),
    },
    diagnostic: {
        log: (niveau: 'info' | 'warn', message: string, contexte?: unknown) => ipcRenderer.invoke('diagnostic:log', niveau, message, contexte),
    },
    export: {
        // L'export suit le filtre de l'écran : mêmes agence, date et agent.
        ventes: (demande: { module: string; agenceId: number; date?: string; userId?: number | null }) =>
            ipcRenderer.invoke('export:ventes', demande),
    },
    miseAJour: {
        // Le main process pousse cet événement quand une mise à jour a été
        // téléchargée (voir UpdateService) — pas d'appel invoke, c'est le
        // main qui initie. Retourne une fonction pour se désabonner.
        surMiseAJourPrete: (callback: (version: string) => void) => {
            const gestionnaire = (_event: unknown, version: string) => callback(version);
            ipcRenderer.on('mise-a-jour:prete', gestionnaire);
            return () => ipcRenderer.removeListener('mise-a-jour:prete', gestionnaire);
        },
    },
};

contextBridge.exposeInMainWorld('api', api);

export type Api = typeof api;
