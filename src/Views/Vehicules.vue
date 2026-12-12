<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Car, RefreshCw } from '@lucide/vue';
import AppSidebarLayout from '@/Layouts/app/AppSidebarLayout.vue';
import Icone from '@/Components/Icone.vue';
import PageEntete from '@/Components/PageEntete.vue';
import { Button } from '@/Components/ui/button';
import { useConfigStore } from '@/Stores/config';

interface VehiculeCatalogue {
    id: number;
    uuid: string;
    immatriculation: string;
    marque: string | null;
    modele: string | null;
    nombre_places: number;
    statut: string;
}

const config = useConfigStore();
const vehicules = ref<VehiculeCatalogue[]>([]);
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

function libelleStatut(statut: string) {
    if (statut === 'disponible') return 'Disponible';
    if (statut === 'maintenance') return 'Maintenance';
    if (statut === 'indisponible') return 'Indisponible';

    return statut;
}

function badgeStatut(statut: string) {
    return [
        'rounded-md px-2.5 py-1 text-xs font-semibold',
        statut === 'disponible'
            ? 'bg-emerald-100 text-emerald-700'
            : statut === 'maintenance'
                ? 'bg-amber-100 text-amber-700'
                : 'bg-muted text-muted-foreground',
    ];
}

async function chargerLocal() {
    chargement.value = true;
    erreur.value = '';

    try {
        vehicules.value = await window.api.referentiel.vehicules();
    } catch (e) {
        vehicules.value = [];
        erreur.value = messageErreur(e, 'Impossible de charger les véhicules locaux.');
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
            message.value = 'Véhicules actualisés depuis admin.';
        } else {
            avertissement.value = resultat.erreur ?? 'Admin injoignable, les véhicules locaux sont affichés.';
        }
    } catch (e) {
        avertissement.value = messageErreur(e, 'Impossible de joindre admin, les véhicules locaux sont affichés.');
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
    <AppSidebarLayout titre="Véhicules">
        <div class="flex flex-col gap-6">
            <PageEntete titre="Véhicules" description="Véhicules disponibles dans le référentiel local">
                <Button type="button" variant="outline" :disabled="actualisation || chargement" @click="actualiser">
                    <Icone nom="refresh" :taille="19" :class="(actualisation || chargement) ? 'animate-spin' : ''" />
                    {{ actualisation ? 'Actualisation...' : 'Actualiser' }}
                </Button>
            </PageEntete>

            <p v-if="message" class="rounded-md bg-muted/50 px-4 py-3 text-sm text-muted-foreground">{{ message }}</p>
            <p v-if="avertissement" class="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-700">{{ avertissement }}</p>
            <p v-if="erreur" class="rounded-md bg-destructive/10 px-4 py-3 text-sm text-destructive">{{ erreur }}</p>

            <section class="overflow-hidden rounded-[20px] border carte-douce bg-card tableau-charte" style="border-color: oklch(0.9 0 0)">
                <p v-if="chargement" class="px-5 py-12 text-center text-sm text-muted-foreground">Chargement des véhicules...</p>
                <p v-else-if="vehicules.length === 0" class="px-5 py-12 text-center text-sm text-muted-foreground">Aucun véhicule synchronisé.</p>

                <div v-else class="overflow-x-auto">
                <table class="w-full text-[0.95rem]">
                    <thead class="bg-muted/40">
                        <tr class="border-b text-left text-muted-foreground">
                            <th class="px-3 py-3 font-medium">Immatriculation</th>
                            <th class="px-3 py-3 font-medium">Marque / modèle</th>
                            <th class="px-3 py-3 text-right font-medium">Places</th>
                            <th class="px-3 py-3 font-medium">Statut</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-for="vehicule in vehicules" :key="vehicule.uuid" class="border-b last:border-0 hover:bg-muted/30">
                            <td class="px-3 py-3 font-semibold">{{ vehicule.immatriculation }}</td>
                            <td class="px-3 py-3">{{ [vehicule.marque, vehicule.modele].filter(Boolean).join(' ') || '—' }}</td>
                            <td class="px-3 py-3 text-right font-semibold">{{ vehicule.nombre_places }}</td>
                            <td class="px-3 py-3">
                                <span :class="badgeStatut(vehicule.statut)">{{ libelleStatut(vehicule.statut) }}</span>
                            </td>
                        </tr>
                    </tbody>
                </table>
                </div>
            </section>
        </div>
    </AppSidebarLayout>
</template>
