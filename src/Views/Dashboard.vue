<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import AppSidebarLayout from '@/Layouts/app/AppSidebarLayout.vue';
import Icone from '@/Components/Icone.vue';
import { libelleRole } from '@/composables/useRolesLibelles';
import { APP_DE_TYPE, LIBELLE_TYPE, useOperationsDuJour, type OperationDuJour, type TypeOperation } from '@/composables/useOperationsDuJour';
import { couleurApp, fondApp, ICONES, noteApp, type IdApp } from '@/lib/teintes';
import { useConfigStore } from '@/Stores/config';
import { useSessionStore } from '@/Stores/session';

const router = useRouter();
const session = useSessionStore();
const config = useConfigStore();
const { operations, charger } = useOperationsDuJour();

const fmt = (n: number) => Math.round(n).toLocaleString('fr-FR').replace(/[  ]/g, ' ');
const deuxChiffres = (n: number) => String(n).padStart(2, '0');
const actif = (m: 'ticket' | 'bagage' | 'courrier' | 'courrier_international') => session.peutModule(m) && config.moduleActif(m);

// --- Horloge (rafraîchie toutes les 20 s) -------------------------------------------------
const maintenant = ref(new Date());
let minuterie: ReturnType<typeof setInterval> | null = null;
onMounted(() => {
    void charger();
    minuterie = setInterval(() => { maintenant.value = new Date(); }, 20_000);
});
onUnmounted(() => { if (minuterie) clearInterval(minuterie); });

const salutation = computed(() => (maintenant.value.getHours() >= 18 ? 'Bonsoir' : 'Bonjour'));
const dateComplete = computed(() => {
    const t = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(maintenant.value);
    return t.charAt(0).toUpperCase() + t.slice(1);
});
const horloge = computed(() => `${deuxChiffres(maintenant.value.getHours())}:${deuxChiffres(maintenant.value.getMinutes())}`);
const gare = computed(() => (config.agence ? `${config.agence.nom} — ${config.agence.ville_nom}` : 'Agence locale'));
const sousTitre = computed(() => [libelleRole(session.role), config.licence?.code_poste ? `Poste ${config.licence.code_poste}` : ''].filter(Boolean).join(' · '));

// --- Actions rapides -----------------------------------------------------------------------
interface Action { id: IdApp; titre: string; sous: string; touche: string; ouvrir: () => void }
const actions = computed<Action[]>(() => {
    const l: Action[] = [];
    if (actif('ticket')) l.push({ id: 'tickets', titre: 'Vendre un ticket', sous: 'Choisir un départ et imprimer le billet', touche: 'F1', ouvrir: () => router.push({ name: 'vente' }) });
    if (actif('bagage')) l.push({ id: 'bagages', titre: 'Enregistrer un bagage', sous: 'Peser, encaisser, étiqueter', touche: 'F2', ouvrir: () => router.push({ name: 'bagages', query: { nouveau: '1' } }) });
    if (actif('courrier')) l.push({ id: 'courrier', titre: 'Envoyer un courrier', sous: 'Colis ou pli vers une autre gare', touche: 'F3', ouvrir: () => router.push({ name: 'courrier' }) });
    if (actif('courrier_international')) l.push({ id: 'intl', titre: 'Courrier international', sous: "Envoi hors Côte d'Ivoire", touche: 'F4', ouvrir: () => router.push({ name: 'courrier-international' }) });
    return l;
});

// --- Votre journée -------------------------------------------------------------------------
const totalEncaisse = computed(() => operations.value.reduce((t, o) => t + o.montant, 0));
const totalMobileMoney = computed(() => operations.value.reduce((t, o) => t + (o.mobileMoney ? o.montant : 0), 0));
interface Stat { libelle: string; valeur: string; unite: string; note: string; couleurNote: string }
const stats = computed<Stat[]>(() => {
    const l: Stat[] = [{ libelle: 'Encaissement du jour', valeur: fmt(totalEncaisse.value), unite: 'FCFA', note: `${operations.value.length} opération${operations.value.length > 1 ? 's' : ''}`, couleurNote: 'oklch(0.48 0 0)' }];
    const partDe = (libelle: string, mobile: boolean, note: string) => {
        const montant = mobile ? totalMobileMoney.value : totalEncaisse.value - totalMobileMoney.value;
        l.push({ libelle, valeur: fmt(montant), unite: 'FCFA', note, couleurNote: 'oklch(0.48 0 0)' });
    };
    partDe('Espèces', false, 'payé à la caisse');
    partDe('Mobile money', true, 'payé en ligne');
    const par = (type: TypeOperation, libelle: string, module: Parameters<typeof actif>[0]) => {
        if (!actif(module)) return;
        const lignes = operations.value.filter((o) => o.type === type);
        l.push({ libelle, valeur: deuxChiffres(lignes.length), unite: '', note: `${fmt(lignes.reduce((t, o) => t + o.montant, 0))} FCFA`, couleurNote: noteApp(APP_DE_TYPE[type]) });
    };
    par('tickets', 'Tickets vendus', 'ticket');
    par('bagages', 'Bagages', 'bagage');
    par('courrier', 'Courriers', 'courrier');
    par('intl', 'Courriers internationaux', 'courrier_international');
    return l;
});

// Encaissements par heure : heure courante en noir, passées en gris, à venir en gris clair.
const heures = computed(() => {
    const parHeure = new Map<number, number>();
    for (const o of operations.value) {
        const h = Number.parseInt(o.heure.slice(0, 2), 10);
        if (Number.isFinite(h)) parHeure.set(h, (parHeure.get(h) ?? 0) + o.montant);
    }
    const courante = maintenant.value.getHours();
    const premiere = Math.min(7, ...parHeure.keys(), courante);
    const derniere = Math.min(23, Math.max(18, courante, ...parHeure.keys()));
    const max = Math.max(1, ...parHeure.values());
    const liste: { h: number; etiquette: string; hauteur: string; couleur: string; titre: string }[] = [];
    for (let h = premiere; h <= derniere; h++) {
        const v = parHeure.get(h) ?? 0;
        liste.push({
            h,
            etiquette: deuxChiffres(h),
            hauteur: v > 0 ? `${Math.max(8, Math.round((v / max) * 100))}%` : '4px',
            couleur: h === courante ? 'var(--foreground)' : h < courante ? 'oklch(0.88 0 0)' : 'oklch(0.955 0 0)',
            titre: `De ${deuxChiffres(h)} h à ${deuxChiffres(h + 1)} h : ${fmt(v)} FCFA`,
        });
    }
    return liste;
});

function finDeCaisse() {
    const premier = actif('ticket') ? 'vente' : actif('bagage') ? 'bagages' : actif('courrier') ? 'courrier' : actif('courrier_international') ? 'courrier-international' : null;
    if (premier) void router.push({ name: premier, query: { finDeCaisse: '1' } });
}
const peutFinDeCaisse = computed(() => actif('ticket') || actif('bagage') || actif('courrier') || actif('courrier_international'));

// --- Mes dernières ventes ------------------------------------------------------------------
const recherche = ref('');
const filtre = ref<'all' | TypeOperation>('all');
const toutAfficher = ref(false);

const filtresDispos = computed(() => {
    const l: { id: 'all' | TypeOperation; libelle: string; icone: string }[] = [{ id: 'all', libelle: 'Tout', icone: 'list' }];
    if (actif('ticket')) l.push({ id: 'tickets', libelle: 'Tickets', icone: ICONES.tickets });
    if (actif('bagage')) l.push({ id: 'bagages', libelle: 'Bagages', icone: ICONES.bagages });
    if (actif('courrier')) l.push({ id: 'courrier', libelle: 'Courriers', icone: ICONES.courrier });
    if (actif('courrier_international')) l.push({ id: 'intl', libelle: 'Internationaux', icone: ICONES.intl });
    return l;
});
const compte = (id: 'all' | TypeOperation) => (id === 'all' ? operations.value.length : operations.value.filter((o) => o.type === id).length);

const ventes = computed(() => {
    const q = recherche.value.trim().toLowerCase();
    return operations.value.filter((o) => (filtre.value === 'all' || o.type === filtre.value) && (!q || [o.ref, o.client, o.telephone, o.detail].join(' ').toLowerCase().includes(q)));
});
const ventesAffichees = computed(() => (toutAfficher.value ? ventes.value : ventes.value.slice(0, 6)));
const libelleCompte = computed(() => {
    const n = operations.value.length;
    return n === 0 ? 'Aucune opération pour le moment' : `${n} opération${n > 1 ? 's' : ''} · dernière à ${operations.value[0].heure}`;
});

// Réimpression : se fait dans l'écran du module (reçu, talon, étiquette). Les tickets n'ont pas de réimpression.
const routeDeType: Record<TypeOperation, string> = { tickets: 'vente', bagages: 'bagages', courrier: 'courrier', intl: 'courrier-international' };
const peutReimprimer = (o: OperationDuJour) => o.type !== 'tickets';
const reimprimer = (o: OperationDuJour) => router.push({ name: routeDeType[o.type], query: { voir: o.uuid } });
</script>

<template>
    <AppSidebarLayout titre="Tableau de bord">
        <div class="mx-auto flex w-full max-w-[1240px] flex-col gap-7 pt-2">
            <!-- En-tête -->
            <div class="flex flex-wrap items-center justify-between gap-4">
                <div class="flex flex-col gap-1">
                    <h1 class="m-0 text-[32px] font-medium leading-[1.15] tracking-[-0.02em]">{{ salutation }}, {{ session.nom }}</h1>
                    <span class="text-sm text-muted-foreground">{{ sousTitre }}</span>
                </div>
                <div class="flex flex-col items-end gap-1.5">
                    <span class="flex items-baseline gap-2.5">
                        <span class="text-[15px] text-muted-foreground">{{ dateComplete }}</span>
                        <span class="text-2xl font-semibold tracking-[-0.01em] tabular-nums">{{ horloge }}</span>
                    </span>
                    <span class="flex items-center gap-[5px] text-sm font-medium">
                        <Icone nom="location_on" :taille="17" style="color: oklch(0.5 0.15 150)" />{{ gare }}
                    </span>
                </div>
            </div>

            <!-- Actions rapides -->
            <div v-if="actions.length" class="grid gap-3" style="grid-template-columns: repeat(auto-fit, minmax(220px, 1fr))">
                <button
                    v-for="a in actions"
                    :key="a.id"
                    type="button"
                    class="flex min-h-[92px] cursor-pointer items-center gap-4 rounded-3xl border-none px-[18px] py-4 text-left transition duration-150 hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-16px_oklch(0_0_0/0.35)]"
                    :style="{ background: fondApp(a.id) }"
                    @click="a.ouvrir()"
                >
                    <span class="grid size-14 shrink-0 place-items-center rounded-[18px] bg-card" :style="{ color: couleurApp(a.id) }"><Icone :nom="ICONES[a.id]" :taille="30" /></span>
                    <span class="flex min-w-0 flex-1 flex-col gap-[3px]">
                        <span class="whitespace-normal text-lg font-semibold" style="color: oklch(0.2 0 0)">{{ a.titre }}</span>
                        <span class="whitespace-normal text-[13px]" style="color: oklch(0.4 0 0)">{{ a.sous }}</span>
                    </span>
                    <span class="shrink-0 rounded-lg px-2 py-[5px] font-mono text-xs font-medium" style="background: oklch(1 0 0 / 0.75); color: oklch(0.35 0 0)">{{ a.touche }}</span>
                </button>
            </div>

            <!-- Votre journée -->
            <section class="flex flex-col gap-[22px] rounded-3xl border carte-douce bg-card p-6" style="border-color: oklch(0.92 0 0)">
                <div class="flex items-baseline justify-between gap-3">
                    <h2 class="m-0 text-lg font-medium">Votre journée</h2>
                    <button
                        v-if="peutFinDeCaisse"
                        type="button"
                        class="flex h-9 items-center gap-1.5 rounded-full border bg-card px-3.5 text-[13px]"
                        style="border-color: oklch(0.9 0 0)"
                        @click="finDeCaisse"
                    >
                        <Icone nom="point_of_sale" :taille="17" />Fin de caisse
                    </button>
                </div>

                <div class="grid gap-[18px]" style="grid-template-columns: repeat(auto-fit, minmax(150px, 1fr))">
                    <div v-for="s in stats" :key="s.libelle" class="flex flex-col gap-1">
                        <span class="text-[13px] text-muted-foreground">{{ s.libelle }}</span>
                        <span class="text-[30px] font-bold leading-[1.1] tracking-[-0.02em]">{{ s.valeur }}<span v-if="s.unite" class="ml-1 text-[13px] font-normal text-muted-foreground">{{ s.unite }}</span></span>
                        <span class="text-[12.5px]" :style="{ color: s.couleurNote }">{{ s.note }}</span>
                    </div>
                </div>

                <div class="flex flex-col gap-2.5">
                    <div class="flex items-center justify-between gap-3">
                        <span class="text-[13px] text-muted-foreground">Encaissements par heure</span>
                        <span class="flex h-6 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[11.5px] text-muted-foreground" style="background: var(--muted)" title="Chaque barre représente le montant encaissé par heure (14 = de 14 h à 15 h)">
                            <Icone nom="schedule" :taille="14" />Heure par heure
                        </span>
                    </div>
                    <div class="flex h-24 items-end gap-2">
                        <div v-for="h in heures" :key="h.h" class="flex h-full flex-1 flex-col items-center justify-end gap-1.5" :title="h.titre">
                            <div class="w-full max-w-[30px] rounded-lg" :style="{ height: h.hauteur, background: h.couleur }" />
                            <span class="text-[11px] text-[var(--faint)]">{{ h.etiquette }}</span>
                        </div>
                    </div>
                </div>
            </section>

            <!-- Mes dernières ventes -->
            <section class="flex flex-col overflow-hidden rounded-3xl border carte-douce bg-card" style="border-color: oklch(0.92 0 0)">
                <div class="flex flex-wrap items-center gap-3 px-6 pb-3.5 pt-5">
                    <div class="mr-auto flex flex-col gap-0.5">
                        <h2 class="m-0 text-lg font-medium">Mes dernières ventes</h2>
                        <span class="text-[13px] text-muted-foreground">{{ libelleCompte }}</span>
                    </div>
                    <label class="flex h-10 w-[min(280px,100%)] items-center gap-2 rounded-full border bg-muted px-3.5" style="border-color: oklch(0.93 0 0)">
                        <Icone nom="search" :taille="19" class="text-muted-foreground" />
                        <input v-model="recherche" class="min-w-0 flex-1 border-none bg-transparent text-sm outline-none" placeholder="N° ticket, nom, téléphone…">
                    </label>
                </div>

                <div class="flex flex-wrap gap-1.5 px-6 pb-3.5">
                    <button
                        v-for="f in filtresDispos"
                        :key="f.id"
                        type="button"
                        class="flex h-[34px] items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium"
                        :style="filtre === f.id ? { background: 'oklch(0.2 0 0)', color: 'oklch(0.99 0 0)', borderColor: 'oklch(0.2 0 0)' } : { background: 'oklch(1 0 0)', color: 'oklch(0.25 0 0)', borderColor: 'oklch(0.9 0 0)' }"
                        @click="filtre = f.id"
                    >
                        <Icone :nom="f.icone" :taille="17" />{{ f.libelle }}<span class="font-normal opacity-70">{{ compte(f.id) }}</span>
                    </button>
                </div>

                <div
                    v-for="o in ventesAffichees"
                    :key="o.type + o.uuid"
                    class="flex items-center gap-3.5 border-t px-6 py-3 hover:bg-muted/50"
                    style="border-color: oklch(0.95 0 0)"
                >
                    <span class="grid size-10 shrink-0 place-items-center rounded-[13px]" :style="{ background: fondApp(APP_DE_TYPE[o.type]), color: couleurApp(APP_DE_TYPE[o.type]) }" :title="LIBELLE_TYPE[o.type]">
                        <Icone :nom="ICONES[APP_DE_TYPE[o.type]]" :taille="21" />
                    </span>
                    <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span class="truncate text-[14.5px] font-medium">{{ o.client }} <span class="font-mono text-[12.5px] font-normal" style="color: oklch(0.5 0 0)">{{ o.ref }}</span></span>
                        <span class="truncate text-[13px] text-muted-foreground">{{ o.heure }} · {{ o.detail }}</span>
                    </div>
                    <div class="flex shrink-0 flex-col items-end gap-0.5">
                        <span class="text-[15px] font-semibold tabular-nums">{{ fmt(o.montant) }} F</span>
                        <span class="inline-flex items-center gap-[5px] text-xs" style="color: oklch(0.45 0 0)"><span class="size-1.5 rounded-full" style="background: var(--etat-ok)" />Payé · {{ o.mobileMoney ? 'Mobile money' : 'Espèces' }}</span>
                    </div>
                    <button
                        v-if="peutReimprimer(o)"
                        type="button"
                        class="grid size-[38px] shrink-0 place-items-center rounded-[20px] border carte-douce bg-card"
                        style="border-color: oklch(0.92 0 0)"
                        title="Réimprimer"
                        @click="reimprimer(o)"
                    >
                        <Icone nom="print" :taille="19" />
                    </button>
                    <span v-else class="size-[38px] shrink-0" />
                </div>

                <div v-if="!ventes.length" class="border-t px-6 py-9 text-center text-sm" style="border-color: oklch(0.95 0 0); color: oklch(0.5 0 0)">
                    {{ operations.length ? 'Aucune vente ne correspond.' : "Aucune vente aujourd'hui." }}
                </div>
                <button
                    v-if="ventes.length > 6"
                    type="button"
                    class="h-12 border-0 border-t text-sm font-medium"
                    style="border-color: oklch(0.95 0 0); background: var(--muted)"
                    @click="toutAfficher = !toutAfficher"
                >
                    {{ toutAfficher ? 'Afficher moins' : `Voir toutes mes ventes (${ventes.length})` }}
                </button>
            </section>
        </div>
    </AppSidebarLayout>
</template>
