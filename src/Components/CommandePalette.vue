<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { toast } from 'vue-sonner';
import Icone from '@/Components/Icone.vue';
import { useCommande } from '@/composables/useCommande';
import { APP_DE_TYPE, LIBELLE_TYPE, useOperationsDuJour } from '@/composables/useOperationsDuJour';
import { couleurApp, fondApp, ICONES, type IdApp } from '@/lib/teintes';
import { useConfigStore } from '@/Stores/config';
import { useSessionStore } from '@/Stores/session';
import { useSynchroStore } from '@/Stores/synchro';

interface Resultat { icone: string; titre: string; sous: string; indice: string; fond: string; couleur: string; lancer: () => void }

const router = useRouter();
const session = useSessionStore();
const config = useConfigStore();
const synchro = useSynchroStore();
const { ouverte, fermer } = useCommande();
const { operations, charger } = useOperationsDuJour();

const requete = ref('');
const index = ref(0);
const champ = ref<HTMLInputElement | null>(null);

const format = (n: number) => Math.round(n).toLocaleString('fr-FR').replace(/[  ]/g, ' ');
const actif = (m: 'ticket' | 'bagage' | 'courrier' | 'courrier_international') => session.peutModule(m) && config.moduleActif(m);

watch(ouverte, async (o) => {
    if (!o) return;
    requete.value = '';
    index.value = 0;
    void charger();
    await nextTick();
    champ.value?.focus();
});

function aller(nom: string, query?: Record<string, string>) {
    fermer();
    void router.push({ name: nom, query });
}

const groupes = computed<[string, Resultat[]][]>(() => {
    const q = requete.value.trim().toLowerCase();
    const correspond = (t: string) => !q || t.toLowerCase().includes(q);

    const actions: Resultat[] = [];
    const ajoutAction = (id: IdApp, icone: string, titre: string, sous: string, indice: string, lancer: () => void) =>
        actions.push({ icone, titre, sous, indice, fond: fondApp(id), couleur: couleurApp(id), lancer });
    if (actif('ticket')) ajoutAction('tickets', 'confirmation_number', 'Vendre un ticket', 'Nouvelle vente', 'F1', () => aller('vente'));
    if (actif('bagage')) ajoutAction('bagages', 'luggage', 'Enregistrer un bagage', 'Peser, encaisser, étiqueter', 'F2', () => aller('bagages', { nouveau: '1' }));
    if (actif('courrier')) ajoutAction('courrier', 'mail', 'Envoyer un courrier', 'Colis ou pli', 'F3', () => aller('courrier'));
    if (actif('courrier_international')) ajoutAction('intl', 'public', 'Courrier international', "Envoi hors Côte d'Ivoire", 'F4', () => aller('courrier-international'));
    const premier = actif('ticket') ? 'vente' : actif('bagage') ? 'bagages' : actif('courrier') ? 'courrier' : actif('courrier_international') ? 'courrier-international' : null;
    if (premier) ajoutAction('parametres', 'point_of_sale', 'Fin de caisse', 'Clôturer et imprimer le bordereau', '', () => aller(premier, { finDeCaisse: '1' }));
    ajoutAction('parametres', 'sync', 'Synchroniser', 'Envoyer les ventes au serveur', '', () => {
        fermer();
        void window.api.config.synchroniserMaintenant().then((r) => {
            void synchro.charger();
            if (r.desactivee) toast.warning("Synchronisation désactivée (mode test) : rien n'a été envoyé.");
            else toast.success('Synchronisation terminée');
        }).catch(() => toast.error('Synchronisation indisponible pour le moment.'));
    });

    const ventes: Resultat[] = q.length >= 2
        ? operations.value
            .filter((o) => [o.ref, o.client, o.telephone, o.detail].join(' ').toLowerCase().includes(q))
            .slice(0, 5)
            .map((o): Resultat => {
                const id = APP_DE_TYPE[o.type];
                const route = o.type === 'tickets' ? 'vente' : o.type === 'bagages' ? 'bagages' : o.type === 'courrier' ? 'courrier' : 'courrier-international';
                return {
                    icone: ICONES[id], titre: `${o.ref} · ${o.client}`, sous: `${o.heure} · ${o.detail} · ${format(o.montant)} F`,
                    indice: o.type === 'tickets' ? 'Ouvrir' : 'Réimprimer', fond: fondApp(id), couleur: couleurApp(id),
                    lancer: () => aller(route, o.type === 'tickets' ? undefined : { voir: o.uuid }),
                };
            })
        : [];

    // « Apps » : uniquement quand on tape (comme la maquette).
    const apps: Resultat[] = q
        ? ([
            ['tickets', 'Vente de tickets', 'vente', actif('ticket')], ['bagages', 'Bagages', 'bagages', actif('bagage')],
            ['courrier', 'Courrier', 'courrier', actif('courrier')], ['intl', 'Courrier international', 'courrier-international', actif('courrier_international')],
            ['voyages', 'Voyages', 'voyages', config.moduleActif('ticket')], ['tarifs', 'Tarifs', 'tarifs', config.moduleActif('ticket')],
            ['vehicules', 'Véhicules', 'vehicules', config.moduleActif('ticket')], ['chauffeurs', 'Chauffeurs', 'chauffeurs', config.moduleActif('ticket')],
            ['historique', 'Historique', 'historique', true], ['agents', 'Agents', 'agents', ['chef_gare', 'super_admin'].includes(session.role)],
            ['parametres', 'Paramètres', 'parametres', true],
        ] as [IdApp, string, string, boolean][])
            .filter(([, nom, , ok]) => ok && correspond(nom))
            .map(([id, nom, route]): Resultat => ({ icone: ICONES[id], titre: `Ouvrir ${nom}`, sous: '', indice: 'App', fond: fondApp(id), couleur: couleurApp(id), lancer: () => aller(route) }))
        : [];

    return ([['Ventes', ventes], ['Actions', actions.filter((a) => correspond(`${a.titre} ${a.sous}`))], ['Apps', apps]] as [string, Resultat[]][]).filter(([, l]) => l.length);
});

const plat = computed(() => groupes.value.flatMap(([, l]) => l));
const indexEffectif = computed(() => Math.min(index.value, Math.max(plat.value.length - 1, 0)));
const position = (g: number, i: number) => groupes.value.slice(0, g).reduce((t, [, l]) => t + l.length, 0) + i;

function touche(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); index.value = Math.min(indexEffectif.value + 1, plat.value.length - 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); index.value = Math.max(indexEffectif.value - 1, 0); }
    else if (e.key === 'Enter' && plat.value[indexEffectif.value]) { e.preventDefault(); plat.value[indexEffectif.value].lancer(); }
    else if (e.key === 'Escape') { e.preventDefault(); fermer(); }
}
</script>

<template>
    <template v-if="ouverte">
        <div class="fixed inset-0 z-50" style="background: oklch(0.2 0 0 / 0.25)" @click="fermer" />
        <div
            class="fixed left-1/2 top-[12vh] z-[51] w-[min(640px,calc(100%-32px))] -translate-x-1/2 overflow-hidden rounded-3xl border carte-douce bg-card"
            style="border-color: oklch(0.9 0 0); box-shadow: 0 30px 60px -20px oklch(0 0 0 / 0.35)"
            role="dialog"
            aria-label="Recherche rapide"
        >
            <label class="flex h-[62px] items-center gap-3 border-b px-5" style="border-color: oklch(0.93 0 0)">
                <Icone nom="search" :taille="24" class="text-muted-foreground" />
                <input
                    ref="champ"
                    v-model="requete"
                    class="min-w-0 flex-1 border-none bg-transparent text-[17px] outline-none"
                    placeholder="Ex. T-88131, Koné, 07 11…, bagage, fin de caisse"
                    @input="index = 0"
                    @keydown="touche"
                >
                <span class="rounded-[7px] px-[7px] py-[3px] font-mono text-[11.5px]" style="background: oklch(0.96 0 0); color: oklch(0.45 0 0)">Échap</span>
            </label>
            <div class="max-h-[56vh] overflow-y-auto p-2">
                <template v-for="([titre, liste], g) in groupes" :key="titre">
                    <div class="px-3 pb-1.5 pt-3 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--faint)]">{{ titre }}</div>
                    <button
                        v-for="(r, i) in liste"
                        :key="titre + i"
                        type="button"
                        class="flex w-full items-center gap-3.5 rounded-[14px] px-3 py-2.5 text-left"
                        :style="{ background: position(g, i) === indexEffectif ? 'var(--accent)' : 'transparent' }"
                        @click="r.lancer()"
                        @mouseenter="index = position(g, i)"
                    >
                        <span class="grid size-[38px] shrink-0 place-items-center rounded-xl" :style="{ background: r.fond, color: r.couleur }"><Icone :nom="r.icone" :taille="21" /></span>
                        <span class="flex min-w-0 flex-1 flex-col gap-px">
                            <span class="truncate text-[15px] font-medium">{{ r.titre }}</span>
                            <span v-if="r.sous" class="truncate text-[12.5px]" style="color: oklch(0.5 0 0)">{{ r.sous }}</span>
                        </span>
                        <span class="shrink-0 text-[12.5px]" style="color: oklch(0.45 0 0)">{{ r.indice }}</span>
                    </button>
                </template>
                <div v-if="!plat.length" class="px-4 py-8 text-center text-sm" style="color: oklch(0.5 0 0)">Aucun résultat pour « {{ requete }} ».</div>
            </div>
            <div class="flex gap-4 border-t px-5 py-2.5 text-xs" style="border-color: oklch(0.94 0 0); color: oklch(0.5 0 0)">
                <span>↑ ↓ naviguer</span><span>Entrée ouvrir</span><span>Échap fermer</span>
            </div>
        </div>
    </template>
</template>
