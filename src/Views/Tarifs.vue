<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { RefreshCw, Tags } from '@lucide/vue';
import AppSidebarLayout from '@/Layouts/app/AppSidebarLayout.vue';
import Icone from '@/Components/Icone.vue';
import PageEntete from '@/Components/PageEntete.vue';
import { Button } from '@/Components/ui/button';
import { useConfigStore } from '@/Stores/config';

interface TarifCatalogue {
    uuid: string;
    trajet: string | null;
    type_billet: string;
    tarification: string;
    montant: number;
    actif: number;
}

const config = useConfigStore();
const tarifs = ref<TarifCatalogue[]>([]);
const chargement = ref(false);
const actualisation = ref(false);
const message = ref('');
const avertissement = ref('');
const erreur = ref('');

function messageErreur(e: unknown, defaut: string) {
    if (!(e instanceof Error)) return defaut;

    return e.message
        .replace(/^Error invoking remote method '[^']+': Error: /, '')
        .replace(/^Error invoking remote method "[^"]+": Error: /, '');
}

function formatMontant(montant: number) {
    return `${new Intl.NumberFormat('fr-FR').format(montant)} FCFA`;
}

function libelleTypeBillet(type: string) {
    if (type === 'aller_retour') return 'Aller-retour';
    if (type === 'retour') return 'Retour';

    return 'Aller simple';
}

function libelleTarification(tarification: string) {
    if (tarification === 'vip') return 'VIP';
    if (tarification === 'enfant') return 'Enfant';
    if (tarification === 'bagage') return 'Bagage';

    return 'Ordinaire';
}

function badgeStatut(actif: number) {
    return [
        'rounded-md px-2.5 py-1 text-xs font-semibold',
        actif ? 'bg-emerald-100 text-emerald-700' : 'bg-muted text-muted-foreground',
    ];
}

async function chargerLocal() {
    if (!config.agence) {
        await config.charger();
    }

    if (!config.agence) {
        tarifs.value = [];
        erreur.value = 'Agence non configurée sur ce poste.';
        return;
    }

    chargement.value = true;
    erreur.value = '';

    try {
        tarifs.value = await window.api.referentiel.tarifsAgence(config.agence.id);
    } catch (e) {
        tarifs.value = [];
        erreur.value = messageErreur(e, 'Impossible de charger les tarifs locaux.');
    } finally {
        chargement.value = false;
    }
}

async function actualiser() {
    actualisation.value = true;
    message.value = '';
    avertissement.value = '';
    erreur.value = '';

    try {
        const resultat = await window.api.config.actualiser();
        await config.charger();

        if (resultat.ok) {
            message.value = 'Tarifs actualisés depuis admin.';
        } else {
            avertissement.value = resultat.erreur ?? 'Admin injoignable, les tarifs locaux sont affichés.';
        }
    } catch (e) {
        avertissement.value = messageErreur(e, 'Impossible de joindre admin, les tarifs locaux sont affichés.');
    } finally {
        await chargerLocal();
        actualisation.value = false;
    }
}

onMounted(() => {
    void chargerLocal();
});
</script>

<template>
    <AppSidebarLayout titre="Tarifs">
        <div class="flex flex-col gap-6">
            <PageEntete titre="Tarifs" description="Tarifs synchronisés pour l'agence actuelle">
                <Button type="button" variant="outline" :disabled="actualisation || chargement" @click="actualiser">
                    <Icone nom="refresh" :taille="19" :class="(actualisation || chargement) ? 'animate-spin' : ''" />
                    {{ actualisation ? 'Actualisation...' : 'Actualiser' }}
                </Button>
            </PageEntete>

            <p v-if="message" class="rounded-md bg-muted/50 px-4 py-3 text-sm text-muted-foreground">{{ message }}</p>
            <p v-if="avertissement" class="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-700">{{ avertissement }}</p>
            <p v-if="erreur" class="rounded-md bg-destructive/10 px-4 py-3 text-sm text-destructive">{{ erreur }}</p>

            <section class="overflow-hidden rounded-[20px] border carte-douce bg-card tableau-charte" style="border-color: oklch(0.9 0 0)">
                <p v-if="chargement" class="px-5 py-12 text-center text-sm text-muted-foreground">Chargement des tarifs...</p>
                <p v-else-if="tarifs.length === 0" class="px-5 py-12 text-center text-sm text-muted-foreground">Aucun tarif synchronisé pour cette agence.</p>

                <div v-else class="overflow-x-auto">
                <table class="w-full text-[0.95rem]">
                    <thead class="bg-muted/40">
                        <tr class="border-b text-left text-muted-foreground">
                            <th class="px-3 py-3 font-medium">Trajet</th>
                            <th class="px-3 py-3 font-medium">Tarification</th>
                            <th class="px-3 py-3 font-medium">Type</th>
                            <th class="px-3 py-3 text-right font-medium">Montant</th>
                            <th class="px-3 py-3 font-medium">Statut</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-for="tarif in tarifs" :key="tarif.uuid" class="border-b last:border-0 hover:bg-muted/30">
                            <td class="px-3 py-3 font-medium">{{ tarif.trajet ?? '—' }}</td>
                            <td class="px-3 py-3">{{ libelleTarification(tarif.tarification) }}</td>
                            <td class="px-3 py-3">{{ libelleTypeBillet(tarif.type_billet) }}</td>
                            <td class="px-3 py-3 text-right font-semibold">{{ formatMontant(tarif.montant) }}</td>
                            <td class="px-3 py-3">
                                <span :class="badgeStatut(tarif.actif)">{{ tarif.actif ? 'Actif' : 'Inactif' }}</span>
                            </td>
                        </tr>
                    </tbody>
                </table>
                </div>
            </section>
        </div>
    </AppSidebarLayout>
</template>
