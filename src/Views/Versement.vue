<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { CircleCheck, CircleX, ExternalLink, RefreshCw } from '@lucide/vue';
import QrcodeVue from 'qrcode.vue';
import AppSidebarLayout from '@/Layouts/app/AppSidebarLayout.vue';
import PageEntete from '@/Components/PageEntete.vue';
import { Button } from '@/Components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/Components/ui/dialog';
import { Input } from '@/Components/ui/input';
import { Label } from '@/Components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/Components/ui/select';

interface Versement { reference: string; montant: number; mode: string; en_ligne: boolean; recu_le: string; heure: string | null }
interface Journee { date: string; vendu: number; verse: number; reste: number; ventes?: Record<string, number>; versements?: Versement[] }
interface Paiement {
    uuid: string; statut: 'en_attente' | 'reussi' | 'echoue'; date_vente: string; montant: number; frais: number; total: number;
    moyen: string; motif: string | null; url: string | null; versement: string | null;
}
interface Situation {
    indisponible: string | null; moyens: Record<string, string>; minimum: number; maximum: number;
    journees: Journee[]; en_attente: Paiement[]; reste_hors_periode?: number; nonEnvoyees: number;
}

const MODULES = [
    { code: 'ticket', libelle: 'Tickets' },
    { code: 'bagage', libelle: 'Bagages' },
    { code: 'courrier', libelle: 'Courrier' },
    { code: 'courrier_international', libelle: 'Courrier international' },
];

const MODES: Record<string, string> = { especes: 'Espèces', banque: 'Banque', mobile_money: 'Mobile money' };

const dateLocale = (ilYA = 0) => new Date(Date.now() - ilYA * 86_400_000).toLocaleDateString('en-CA');
const aujourdhui = dateLocale();
const du = ref(aujourdhui);
const au = ref(aujourdhui);

const RACCOURCIS = [
    { libelle: "Aujourd'hui", debut: aujourdhui },
    { libelle: '7 jours', debut: dateLocale(6) },
    { libelle: 'Ce mois', debut: `${aujourdhui.slice(0, 8)}01` },
];

function voirPeriode(debut: string) {
    du.value = debut;
    au.value = aujourdhui;
}

const situation = ref<Situation | null>(null);
const erreur = ref('');
const chargement = ref(true);

const fcfa = (n: number) => `${new Intl.NumberFormat('fr-FR').format(n)} FCFA`;
const jour = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const totalReste = computed(() => situation.value?.journees.reduce((somme, j) => somme + j.reste, 0) ?? 0);
const enAttenteSur = (date: string) => situation.value?.en_attente.some((p) => p.date_vente === date) ?? false;

async function charger() {
    chargement.value = true;
    const demande = { du: du.value, au: au.value };
    const reponse = await window.api.versement.situation(demande);
    // Une autre période a été choisie pendant l'appel.
    if (demande.du !== du.value || demande.au !== au.value) return;
    chargement.value = false;
    erreur.value = reponse.ok ? '' : reponse.message;
    if (reponse.ok) situation.value = reponse.donnees as Situation;
}

// ------------------------------------------------------------- saisie
const journee = ref<Journee | null>(null);
const montant = ref<number | string>('');
const moyen = ref('wave');
const envoi = ref(false);
const erreurSaisie = ref('');

function verser(j: Journee) {
    journee.value = j;
    montant.value = Math.min(j.reste, situation.value!.maximum);
    erreurSaisie.value = '';
}

async function payer() {
    if (!journee.value || envoi.value) return;
    envoi.value = true;
    erreurSaisie.value = '';
    const reponse = await window.api.versement.payer({ dateVente: journee.value.date, montant: Number(montant.value), moyen: moyen.value });
    envoi.value = false;
    if (!reponse.ok) {
        erreurSaisie.value = reponse.message;
        return;
    }
    journee.value = null;
    suivre(reponse.donnees as Paiement);
    void charger();
}

// ------------------------------------------------------------- paiement
const paiement = ref<Paiement | null>(null);
let minuterie: ReturnType<typeof setTimeout> | null = null;

function arreter() {
    if (minuterie) clearTimeout(minuterie);
    minuterie = null;
}

function suivre(p: Paiement) {
    arreter();
    paiement.value = p;
    if (p.statut === 'en_attente') minuterie = setTimeout(verifier, 5000);
}

async function verifier() {
    const courant = paiement.value;
    if (!courant) return;
    const reponse = await window.api.versement.statut(courant.uuid);
    // La fenêtre a pu être fermée pendant l'appel.
    if (paiement.value?.uuid !== courant.uuid) return;
    const recu = reponse.ok ? (reponse.donnees as Paiement) : courant;
    suivre(recu);
    if (recu.statut !== 'en_attente') void charger();
}

function fermer() {
    arreter();
    paiement.value = null;
    void charger();
}

async function abandonner(p: Paiement) {
    const reponse = await window.api.versement.abandonner(p.uuid);
    if (!reponse.ok) erreur.value = reponse.message;
    await charger();
}

const ouvrir = (url: string) => window.api.versement.ouvrir(url);

watch([du, au], () => {
    if (du.value && au.value && du.value <= au.value) void charger();
});

onMounted(charger);
onBeforeUnmount(arreter);
</script>

<template>
    <AppSidebarLayout titre="Versement">
        <div class="flex flex-col gap-6">
            <PageEntete titre="Versement" description="Versez en ligne l'argent de vos ventes">
                <Button variant="outline" :disabled="chargement" @click="charger">
                    <RefreshCw :class="{ 'animate-spin': chargement }" /> Actualiser
                </Button>
            </PageEntete>

            <div class="flex flex-wrap items-end gap-3">
                <div class="space-y-1">
                    <Label for="v-du">Du</Label>
                    <Input id="v-du" v-model="du" type="date" :max="au" class="w-40" />
                </div>
                <div class="space-y-1">
                    <Label for="v-au">Au</Label>
                    <Input id="v-au" v-model="au" type="date" :min="du" :max="aujourdhui" class="w-40" />
                </div>
                <Button
                    v-for="r in RACCOURCIS"
                    :key="r.libelle"
                    :variant="du === r.debut && au === aujourdhui ? 'default' : 'outline'"
                    @click="voirPeriode(r.debut)"
                >
                    {{ r.libelle }}
                </Button>
            </div>

            <p v-if="erreur || situation?.indisponible" class="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-5 py-4 text-sm">
                {{ erreur || situation?.indisponible }}
            </p>
            <p v-else-if="situation?.nonEnvoyees" class="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-5 py-4 text-sm">
                {{ situation.nonEnvoyees }} opération(s) pas encore envoyée(s) à admin : les montants ci-dessous peuvent être incomplets.
            </p>

            <template v-if="situation && !situation.indisponible">
                <section v-for="p in situation.en_attente" :key="p.uuid" class="carte-douce flex flex-wrap items-center gap-4 rounded-[20px] border bg-card px-5 py-4">
                    <div class="flex-1">
                        <p class="font-medium">Paiement en attente — {{ fcfa(p.total) }}</p>
                        <p class="text-sm text-muted-foreground">Ventes du {{ jour(p.date_vente) }} · {{ situation.moyens[p.moyen] ?? p.moyen }}</p>
                    </div>
                    <Button variant="ghost" @click="abandonner(p)">Abandonner</Button>
                    <Button @click="suivre(p)">Reprendre le paiement</Button>
                </section>

                <div class="carte-douce flex flex-wrap items-baseline justify-between gap-2 rounded-[20px] border bg-card px-5 py-4">
                    <div>
                        <h2 class="m-0 text-lg font-medium">Total à verser sur la période</h2>
                        <p v-if="situation.reste_hors_periode" class="m-0 text-sm text-amber-600">
                            Il reste aussi {{ fcfa(situation.reste_hors_periode) }} sur d'autres journées.
                        </p>
                    </div>
                    <span class="text-3xl font-semibold tabular-nums">{{ fcfa(totalReste) }}</span>
                </div>

                <p v-if="!situation.journees.length" class="carte-douce rounded-[20px] border bg-card px-5 py-12 text-center text-sm text-muted-foreground">
                    Aucune vente sur cette période.
                </p>

                <section v-for="j in situation.journees" :key="j.date" class="carte-douce overflow-hidden rounded-[20px] border bg-card">
                    <div class="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
                        <h2 class="m-0 text-lg font-medium first-letter:uppercase">{{ jour(j.date) }}</h2>
                        <Button v-if="j.reste > 0" :disabled="enAttenteSur(j.date) || j.reste < situation.minimum" @click="verser(j)">
                            Verser {{ fcfa(j.reste) }}
                        </Button>
                        <span v-else class="flex items-center gap-1.5 text-sm font-medium text-emerald-600">
                            <CircleCheck class="size-4" /> Tout est versé
                        </span>
                    </div>

                    <dl v-if="j.ventes" class="grid grid-cols-2 gap-px bg-border lg:grid-cols-4">
                        <div v-for="module in MODULES" :key="module.code" class="bg-card px-5 py-3">
                            <dt class="text-sm text-muted-foreground">{{ module.libelle }}</dt>
                            <dd class="m-0 font-medium tabular-nums" :class="{ 'text-muted-foreground': !j.ventes[module.code] }">
                                {{ fcfa(j.ventes[module.code] ?? 0) }}
                            </dd>
                        </div>
                    </dl>

                    <dl class="grid gap-px border-t bg-border sm:grid-cols-3">
                        <div class="bg-card px-5 py-3">
                            <dt class="text-sm text-muted-foreground">Total vendu</dt>
                            <dd class="m-0 text-lg font-semibold tabular-nums">{{ fcfa(j.vendu) }}</dd>
                        </div>
                        <div class="bg-card px-5 py-3">
                            <dt class="text-sm text-muted-foreground">Déjà versé</dt>
                            <dd class="m-0 text-lg font-semibold tabular-nums">{{ fcfa(j.verse) }}</dd>
                        </div>
                        <div class="bg-card px-5 py-3">
                            <dt class="text-sm text-muted-foreground">Reste à verser</dt>
                            <dd class="m-0 text-lg font-semibold tabular-nums">{{ fcfa(j.reste) }}</dd>
                        </div>
                    </dl>

                    <ul v-if="j.versements?.length" class="m-0 list-none divide-y border-t p-0">
                        <li v-for="v in j.versements" :key="v.reference" class="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm">
                            <span class="font-mono text-xs">{{ v.reference }}</span>
                            <span class="flex-1 text-muted-foreground">
                                {{ v.en_ligne ? 'Payé en ligne' : (MODES[v.mode] ?? v.mode) }}
                                · le {{ new Date(`${v.recu_le}T00:00:00`).toLocaleDateString('fr-FR') }}<template v-if="v.heure"> à {{ v.heure }}</template>
                            </span>
                            <span class="font-semibold tabular-nums">{{ fcfa(v.montant) }}</span>
                        </li>
                    </ul>
                </section>

            </template>
        </div>

        <Dialog :open="journee !== null" @update:open="(ouvert: boolean) => !ouvert && (journee = null)">
            <DialogContent class="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Versement</DialogTitle>
                    <DialogDescription v-if="journee">Ventes du {{ jour(journee.date) }} · reste {{ fcfa(journee.reste) }}</DialogDescription>
                </DialogHeader>
                <form class="space-y-4" @submit.prevent="payer">
                    <div class="space-y-1.5">
                        <Label for="v-montant">Montant (FCFA)</Label>
                        <Input id="v-montant" v-model="montant" type="number" step="1" :min="situation?.minimum" :max="journee ? Math.min(journee.reste, situation?.maximum ?? journee.reste) : undefined" required />
                    </div>
                    <div class="space-y-1.5">
                        <Label>Mode de paiement</Label>
                        <Select v-model="moyen">
                            <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem v-for="(libelle, code) in situation?.moyens" :key="code" :value="String(code)">{{ libelle }}</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <p v-if="erreurSaisie" class="text-sm text-destructive">{{ erreurSaisie }}</p>
                    <DialogFooter>
                        <Button type="button" variant="outline" @click="journee = null">Annuler</Button>
                        <Button type="submit" :disabled="envoi">{{ envoi ? 'Préparation…' : 'Payer' }}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>

        <Dialog :open="paiement !== null" @update:open="(ouvert: boolean) => !ouvert && fermer()">
            <DialogContent class="text-center sm:max-w-sm">
                <template v-if="paiement?.statut === 'en_attente'">
                    <DialogHeader>
                        <DialogTitle class="text-center">Payer {{ fcfa(paiement.total) }}</DialogTitle>
                        <DialogDescription class="text-center">
                            Scannez ce code avec votre téléphone, puis validez le paiement.
                            <template v-if="paiement.frais > 0"> Frais compris : {{ fcfa(paiement.frais) }}.</template>
                        </DialogDescription>
                    </DialogHeader>
                    <div v-if="paiement.url" class="mx-auto rounded-2xl bg-white p-4">
                        <QrcodeVue :value="paiement.url" :size="200" level="M" render-as="svg" />
                    </div>
                    <p class="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                        <RefreshCw class="size-4 animate-spin" /> En attente de la confirmation…
                    </p>
                    <Button v-if="paiement.url" variant="outline" @click="ouvrir(paiement.url)">
                        <ExternalLink /> Ouvrir sur cet ordinateur
                    </Button>
                </template>
                <template v-else-if="paiement">
                    <CircleCheck v-if="paiement.statut === 'reussi'" class="mx-auto size-14 text-emerald-600" />
                    <CircleX v-else class="mx-auto size-14 text-destructive" />
                    <DialogHeader>
                        <DialogTitle class="text-center">{{ paiement.statut === 'reussi' ? 'Versement enregistré' : 'Paiement non abouti' }}</DialogTitle>
                        <DialogDescription class="text-center">
                            {{ paiement.statut === 'reussi' ? `${fcfa(paiement.montant)} · ${paiement.versement}` : paiement.motif }}
                        </DialogDescription>
                    </DialogHeader>
                    <Button @click="fermer">Fermer</Button>
                </template>
            </DialogContent>
        </Dialog>
    </AppSidebarLayout>
</template>
