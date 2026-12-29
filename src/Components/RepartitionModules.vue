<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Checkbox } from '@/Components/ui/checkbox';
import { Input } from '@/Components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/Components/ui/select';

/**
 * Le montant saisi se répartit sur les modules cochés : un seul module le reçoit
 * en entier, au-delà de ce qu'il doit on coche les autres. Le voyage ne concerne
 * que les billets.
 */
export interface VoyageAVerser { uuid: string; libelle: string; vendu: number; reste: number; payable: number }

const MODULES = [
    { code: 'ticket', libelle: 'Tickets' },
    { code: 'bagage', libelle: 'Bagages' },
    { code: 'courrier', libelle: 'Courrier' },
    { code: 'courrier_international', libelle: 'Courrier international' },
];
const TOUS = 'tous';

const props = defineProps<{
    montant: number | string;
    vendus: Record<string, number>;
    /** Ce qu'admin accepte d'encaisser, module par module. */
    restes: Record<string, number>;
    voyages: VoyageAVerser[];
}>();
const montants = defineModel<Record<string, number | string>>({ required: true });
/** Vide : pas encore choisi. « tous » ou l'identifiant d'un voyage. */
const voyage = defineModel<string>('voyage', { required: true });

const coches = ref<string[]>([]);
const fcfa = (n: number) => `${new Intl.NumberFormat('fr-FR').format(n)} FCFA`;
const affiches = computed(() => MODULES.filter((m) => (props.vendus[m.code] ?? 0) > 0));
const choisi = computed(() => props.voyages.find((v) => v.uuid === voyage.value) ?? null);
/** Il y a des voyages : on doit dire pour lequel on verse les billets. */
const voyageAttendu = computed(() => props.voyages.length > 0 && voyage.value === '');
const maximum = (code: string) => (code === 'ticket' && choisi.value ? choisi.value.payable : (props.restes[code] ?? 0));
const recu = computed(() => Number(props.montant) || 0);
const reparti = computed(() => MODULES.reduce((somme, m) => somme + (Number(montants.value[m.code]) || 0), 0));
const aRepartir = computed(() => recu.value - reparti.value);
const tous = computed(() => affiches.value.some((m) => (props.restes[m.code] ?? 0) > 0)
    && affiches.value.every((m) => (props.restes[m.code] ?? 0) <= 0 || coches.value.includes(m.code)));

const part = (code: string, disponible: number) =>
    code === 'ticket' && voyageAttendu.value ? 0 : Math.max(0, Math.min(maximum(code), disponible));

/** Sert les modules cochés dans l'ordre, sans dépasser ce que chacun doit encore. */
function repartir() {
    let disponible = recu.value;
    for (const m of MODULES) {
        const somme = coches.value.includes(m.code) ? part(m.code, disponible) : 0;
        montants.value[m.code] = somme || '';
        disponible -= somme;
    }
}

function cocher(code: string, coche: boolean) {
    coches.value = coche ? [...coches.value, code] : coches.value.filter((c) => c !== code);
    montants.value[code] = coche ? part(code, aRepartir.value) || '' : '';
}

function cocherTous(coche: boolean) {
    coches.value = coche ? affiches.value.filter((m) => (props.restes[m.code] ?? 0) > 0).map((m) => m.code) : [];
    repartir();
}

watch([recu, voyage], repartir);
</script>

<template>
    <div class="space-y-2">
        <p class="m-0 text-sm font-medium">Versement pour</p>
        <p v-if="recu <= 0" class="m-0 text-sm text-muted-foreground">Saisissez d'abord le montant.</p>
        <div class="divide-y rounded-2xl border">
            <label class="flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium">
                <Checkbox :model-value="tous" :disabled="recu <= 0" @update:model-value="(v) => cocherTous(v === true)" />
                Tous les modules
            </label>
            <div v-for="m in affiches" :key="m.code" class="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2">
                <Checkbox
                    :id="`repartition-${m.code}`"
                    :model-value="coches.includes(m.code)"
                    :disabled="recu <= 0 || (restes[m.code] ?? 0) <= 0"
                    @update:model-value="(v) => cocher(m.code, v === true)"
                />
                <label :for="`repartition-${m.code}`" class="min-w-0 flex-1 text-sm">
                    {{ m.libelle }}
                    <span class="block text-xs text-muted-foreground">{{ maximum(m.code) > 0 ? `reste ${fcfa(maximum(m.code))}` : 'déjà versé' }}</span>
                </label>
                <Input
                    type="number"
                    min="0"
                    step="1"
                    class="w-32 text-right"
                    :aria-label="`Montant pour ${m.libelle}`"
                    :disabled="!coches.includes(m.code) || (m.code === 'ticket' && voyageAttendu)"
                    :model-value="montants[m.code] ?? ''"
                    @update:model-value="(v) => (montants[m.code] = v)"
                />
                <div v-if="m.code === 'ticket' && voyages.length && coches.includes('ticket')" class="w-full min-w-0 pl-7">
                    <Select v-model="voyage">
                        <SelectTrigger aria-label="Voyage" class="w-full min-w-0 [&>[data-slot=select-value]]:!block [&>[data-slot=select-value]]:truncate">
                            <SelectValue placeholder="Choisir le voyage, ou tous les voyages" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem :value="TOUS">Tous les voyages — reste {{ fcfa(restes.ticket ?? 0) }}</SelectItem>
                            <SelectItem v-for="v in voyages" :key="v.uuid" :value="v.uuid" :disabled="v.payable <= 0">
                                {{ v.libelle }} — {{ !v.vendu ? 'aucune vente' : v.reste > 0 ? `reste ${fcfa(v.reste)}` : 'versé' }}
                            </SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <p v-if="Number(montants[m.code]) > maximum(m.code)" class="m-0 w-full pl-7 text-xs text-destructive">
                    Maximum : {{ fcfa(maximum(m.code)) }}.
                </p>
            </div>
        </div>
        <p v-if="recu > 0 && aRepartir !== 0" class="m-0 text-sm text-amber-600">
            {{ aRepartir > 0 ? `Reste à répartir : ${fcfa(aRepartir)}` : `Réparti en trop : ${fcfa(-aRepartir)}` }}
        </p>
    </div>
</template>
