<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RefreshCw } from '@lucide/vue';
import AppSidebarLayout from '@/Layouts/app/AppSidebarLayout.vue';
import PageEntete from '@/Components/PageEntete.vue';
import DetailVersement, { detailModules, fcfa, MODES, MODULES, type VersementLigne } from '@/Components/DetailVersement.vue';
import { Button } from '@/Components/ui/button';

interface Caissier {
    uuid: string; nom: string; erreur: string | null;
    voyages: { uuid: string; libelle: string }[];
    absentes: { nombre: number; montant: number; motif: string | null } | null;
    journee: null | {
        vendu: number; verse: number; reste: number; ventes: Record<string, number>;
        modules: Record<string, { reste: number }>; versements: VersementLigne[];
    };
}
interface Consultation { date: string; caissiers: Caissier[]; indisponible: string | null; nonEnvoyees: number }

const consultation = ref<Consultation | null>(null);
const erreur = ref('');
const chargement = ref(true);
const detail = ref<{ versement: VersementLigne; voyage?: string } | null>(null);

const jour = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const totaux = computed(() => (['vendu', 'verse', 'reste'] as const).map((cle) => ({
    libelle: { vendu: 'Total vendu', verse: 'Déjà versé', reste: 'Reste à verser' }[cle],
    montant: consultation.value?.caissiers.reduce((somme, c) => somme + (c.journee?.[cle] ?? 0), 0) ?? 0,
})));

async function charger() {
    chargement.value = true;
    const reponse = await window.api.versement.consultation();
    chargement.value = false;
    erreur.value = reponse.ok ? '' : reponse.message;
    if (reponse.ok) consultation.value = reponse.donnees as Consultation;
}

const ouvrir = (c: Caissier, versement: VersementLigne) =>
    (detail.value = { versement, voyage: c.voyages.find((v) => v.uuid === versement.voyage_uuid)?.libelle });

onMounted(charger);
</script>

<template>
    <AppSidebarLayout titre="Versement">
        <div class="flex flex-col gap-6">
            <PageEntete titre="Versement" description="Versements des caissiers de la gare — consultation">
                <Button variant="outline" :disabled="chargement" @click="charger">
                    <RefreshCw :class="{ 'animate-spin': chargement }" /> Actualiser
                </Button>
            </PageEntete>

            <p v-if="erreur || consultation?.indisponible" class="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-5 py-4 text-sm">
                {{ erreur || consultation?.indisponible }}
            </p>

            <template v-if="consultation">
                <dl class="carte-douce m-0 grid gap-px overflow-hidden rounded-[20px] border bg-border sm:grid-cols-3">
                    <div v-for="t in totaux" :key="t.libelle" class="bg-card px-5 py-4">
                        <dt class="text-sm text-muted-foreground">{{ t.libelle }}</dt>
                        <dd class="m-0 text-2xl font-semibold tabular-nums">{{ fcfa(t.montant) }}</dd>
                    </div>
                </dl>

                <p v-if="!consultation.caissiers.length" class="carte-douce rounded-[20px] border bg-card px-5 py-12 text-center text-sm text-muted-foreground">
                    Aucune vente sur ce poste aujourd'hui.
                </p>

                <section v-for="c in consultation.caissiers" :key="c.uuid" class="carte-douce overflow-hidden rounded-[20px] border bg-card">
                    <div class="flex flex-wrap items-baseline justify-between gap-2 border-b px-5 py-4">
                        <h2 class="m-0 text-lg font-medium">{{ c.nom }}</h2>
                        <span class="text-sm text-muted-foreground first-letter:uppercase">{{ jour(consultation.date) }}</span>
                    </div>

                    <p v-if="c.erreur" class="m-0 px-5 py-4 text-sm text-amber-600">{{ c.erreur }}</p>
                    <template v-else-if="c.journee">
                        <p v-if="c.absentes?.nombre" class="m-0 border-b px-5 py-3 text-sm text-amber-600">
                            {{ c.absentes.nombre }} vente(s) pas chez admin ({{ fcfa(c.absentes.montant) }})<template v-if="c.absentes.motif"> : « {{ c.absentes.motif }} »</template>
                        </p>

                        <dl class="m-0 grid grid-cols-2 gap-px bg-border lg:grid-cols-4">
                            <div v-for="m in MODULES" :key="m.code" class="bg-card px-5 py-3">
                                <dt class="text-sm text-muted-foreground">{{ m.libelle }}</dt>
                                <dd class="m-0 font-medium tabular-nums" :class="{ 'text-muted-foreground': !c.journee.ventes[m.code] }">
                                    {{ fcfa(c.journee.ventes[m.code] ?? 0) }}
                                </dd>
                                <dd v-if="c.journee.ventes[m.code]" class="m-0 text-xs text-muted-foreground">
                                    {{ c.journee.modules[m.code]?.reste ? `reste ${fcfa(c.journee.modules[m.code].reste)}` : 'versé' }}
                                </dd>
                            </div>
                        </dl>

                        <dl class="m-0 grid gap-px border-t bg-border sm:grid-cols-3">
                            <div class="bg-card px-5 py-3">
                                <dt class="text-sm text-muted-foreground">Total vendu</dt>
                                <dd class="m-0 text-lg font-semibold tabular-nums">{{ fcfa(c.journee.vendu) }}</dd>
                            </div>
                            <div class="bg-card px-5 py-3">
                                <dt class="text-sm text-muted-foreground">Déjà versé</dt>
                                <dd class="m-0 text-lg font-semibold tabular-nums">{{ fcfa(c.journee.verse) }}</dd>
                            </div>
                            <div class="bg-card px-5 py-3">
                                <dt class="text-sm text-muted-foreground">Reste à verser</dt>
                                <dd class="m-0 text-lg font-semibold tabular-nums">{{ fcfa(c.journee.reste) }}</dd>
                            </div>
                        </dl>

                        <ul v-if="c.journee.versements.length" class="m-0 list-none divide-y border-t p-0">
                            <li v-for="v in c.journee.versements" :key="v.reference" class="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm hover:bg-muted/40" @click="ouvrir(c, v)">
                                <button type="button" class="font-mono text-xs underline-offset-2 hover:underline" :aria-label="`Voir le détail du versement ${v.reference}`">{{ v.reference }}</button>
                                <span class="flex-1 text-muted-foreground">
                                    {{ v.en_ligne ? 'Payé en ligne' : (MODES[v.mode] ?? v.mode) }}
                                    <template v-if="detailModules(v)"> · {{ detailModules(v) }}</template>
                                </span>
                                <span class="font-semibold tabular-nums">{{ fcfa(v.montant) }}</span>
                            </li>
                        </ul>
                    </template>
                </section>
            </template>
        </div>

        <DetailVersement :versement="detail?.versement ?? null" :voyage="detail?.voyage" @fermer="detail = null" />
    </AppSidebarLayout>
</template>
