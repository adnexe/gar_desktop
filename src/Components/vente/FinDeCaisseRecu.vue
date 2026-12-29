<script setup lang="ts">
export interface RapportFinDeCaisse {
    date: string;
    voyages: {
        trajet_id: number;
        trajet: string;
        date_depart: string;
        heure_depart: string;
        numero_depart: number;
        nombre_tickets: number;
        montant_ventes: number;
        timbre_total: number;
        commission_total: number;
        montant_total: number;
        montant_net: number;
        /** Payé sur le téléphone du client : la caissière ne l'a pas en main. */
        mobile_money?: number;
    }[];
    nombre_tickets_total: number;
    montant_total: number;
    montant_ventes_total: number;
    timbre_total: number;
    commission_total: number;
    montant_net_total: number;
    mobile_money_total?: number;
    agents: string[];
}

defineProps<{
    rapport: RapportFinDeCaisse | null;
    agence: string;
    caissier: string;
    /** Libellé du voyage quand la fin de caisse ne concerne qu'un seul départ. */
    voyage?: string;
    placesVendues?: number;
    placesRestantes?: number;
}>();

const formatMontant = (m: number) => new Intl.NumberFormat('fr-FR').format(m) + ' FCFA';
</script>

<template>
    <div v-if="rapport" class="ticket-recu" style="width: var(--impression-largeur-contenu, 70mm); margin: 0">
        <p class="text-center font-bold">{{ agence }}</p>
        <p class="text-center font-bold">{{ voyage ? 'FIN DE CAISSE — VOYAGE' : 'FIN DE CAISSE' }}</p>
        <p style="border-top: 1px dashed #000; margin: 4px 0" />

        <div class="ligne" style="display:flex;justify-content:space-between">
            <span>Date</span>
            <span>{{ rapport.date }}</span>
        </div>
        <div class="ligne" style="display:flex;justify-content:space-between">
            <span>Caissier</span>
            <span>{{ caissier }}</span>
        </div>
        <div v-if="rapport.agents.length" class="ligne" style="display:flex;justify-content:space-between;gap:8px">
            <span>Agent(s)</span>
            <span style="text-align:right">{{ rapport.agents.join(', ') }}</span>
        </div>
        <p v-if="voyage" style="font-weight: 700">{{ voyage }}</p>
        <div v-if="voyage && placesVendues !== undefined" class="ligne" style="display:flex;justify-content:space-between">
            <span>Places vendues</span>
            <span>{{ placesVendues }}</span>
        </div>
        <div v-if="voyage && placesRestantes !== undefined" class="ligne" style="display:flex;justify-content:space-between">
            <span>Places restantes</span>
            <span>{{ placesRestantes }}</span>
        </div>

        <p style="border-top: 1px dashed #000; margin: 4px 0" />

        <div v-for="v in rapport.voyages" :key="v.trajet_id" style="margin-bottom: 4px">
            <p style="font-weight: 700">{{ v.trajet }} — {{ v.heure_depart }}</p>
            <div class="ligne" style="display:flex;justify-content:space-between">
                <span>{{ v.nombre_tickets }} ticket(s)</span>
                <span>{{ formatMontant(v.montant_total) }}</span>
            </div>
            <div class="ligne" style="display:flex;justify-content:space-between;font-size:11px">
                <span>Billets</span>
                <span>{{ formatMontant(v.montant_ventes) }}</span>
            </div>
            <div class="ligne" style="display:flex;justify-content:space-between;font-size:11px">
                <span>Timbre</span>
                <span>{{ formatMontant(v.timbre_total) }}</span>
            </div>
            <div class="ligne" style="display:flex;justify-content:space-between;font-size:11px">
                <span>Commission</span>
                <span>-{{ formatMontant(v.commission_total) }}</span>
            </div>
            <div v-if="v.mobile_money" class="ligne" style="display:flex;justify-content:space-between;font-size:11px">
                <span>Mobile money</span>
                <span>-{{ formatMontant(v.mobile_money) }}</span>
            </div>
            <div class="ligne" style="display:flex;justify-content:space-between;font-size:11px;font-weight:700">
                <span>Net espèces</span>
                <span>{{ formatMontant(v.montant_net - (v.mobile_money ?? 0)) }}</span>
            </div>
        </div>

        <p v-if="rapport.voyages.length === 0" class="text-center">Aucune vente ce jour.</p>

        <p style="border-top: 1px dashed #000; margin: 4px 0" />

        <div class="ligne" style="display:flex;justify-content:space-between;font-weight:700">
            <span>Total tickets</span>
            <span>{{ rapport.nombre_tickets_total }}</span>
        </div>
        <div class="ligne" style="display:flex;justify-content:space-between">
            <span>Total billets</span>
            <span>{{ formatMontant(rapport.montant_ventes_total) }}</span>
        </div>
        <div class="ligne" style="display:flex;justify-content:space-between">
            <span>Total timbre</span>
            <span>{{ formatMontant(rapport.timbre_total) }}</span>
        </div>
        <div class="ligne" style="display:flex;justify-content:space-between">
            <span>Total commission</span>
            <span>{{ formatMontant(rapport.commission_total) }}</span>
        </div>
        <div class="ligne" style="display:flex;justify-content:space-between;font-weight:700;font-size:13px">
            <span>Montant global encaissé</span>
            <span>{{ formatMontant(rapport.montant_total) }}</span>
        </div>
        <div class="ligne" style="display:flex;justify-content:space-between;font-weight:700">
            <span>Dont espèces</span>
            <span>{{ formatMontant(rapport.montant_total - (rapport.mobile_money_total ?? 0)) }}</span>
        </div>
        <div class="ligne" style="display:flex;justify-content:space-between">
            <span>Dont mobile money</span>
            <span>{{ formatMontant(rapport.mobile_money_total ?? 0) }}</span>
        </div>
        <div class="ligne" style="display:flex;justify-content:space-between;font-weight:700;font-size:13px">
            <span>Net à remettre en espèces</span>
            <span>{{ formatMontant(rapport.montant_net_total - (rapport.mobile_money_total ?? 0)) }}</span>
        </div>
    </div>
</template>

<style scoped>
/* !important nécessaire : une règle globale (app.css) force overflow-wrap:
 * anywhere + word-break: break-word sur tout span du reçu, pour ne jamais
 * dépasser la zone imprimable. Sur une étiquette longue (« Montant global
 * encaissé »), ça coupe en plein milieu d'un mot dès que la place manque.
 * keep-all autorise toujours le retour à la ligne (entre les mots), juste
 * plus jamais en plein milieu d'un mot. */
.ligne span:first-child {
    overflow-wrap: normal !important;
    word-break: keep-all !important;
}
</style>
