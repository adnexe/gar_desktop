<script lang="ts">
export interface VersementLigne {
    voyage_uuid?: string | null; montants?: Record<string, number>; reference: string; montant: number;
    mode: string; en_ligne: boolean; recu_le: string; heure: string | null;
}

export const MODULES = [
    { code: 'ticket', libelle: 'Tickets' },
    { code: 'bagage', libelle: 'Bagages' },
    { code: 'courrier', libelle: 'Courrier' },
    { code: 'courrier_international', libelle: 'Courrier international' },
];
export const MODES: Record<string, string> = { especes: 'Espèces', banque: 'Banque', mobile_money: 'Mobile money' };
export const fcfa = (n: number) => `${new Intl.NumberFormat('fr-FR').format(n)} FCFA`;
export const detailModules = (v: VersementLigne) => MODULES.filter((m) => (v.montants?.[m.code] ?? 0) > 0)
    .map((m) => `${m.libelle} ${fcfa(v.montants![m.code])}`)
    .join(' · ');
</script>

<script setup lang="ts">
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/Components/ui/dialog';

/** Tout ce qu'on sait d'un versement, à partir de sa ligne. */
defineProps<{ versement: VersementLigne | null; voyage?: string }>();
const emit = defineEmits<{ fermer: [] }>();
</script>

<template>
    <Dialog :open="versement !== null" @update:open="(ouvert: boolean) => !ouvert && emit('fermer')">
        <DialogContent v-if="versement" class="max-h-[90vh] overflow-y-auto sm:max-w-md">
            <DialogHeader>
                <DialogTitle>Versement {{ versement.reference }}</DialogTitle>
                <DialogDescription>
                    {{ versement.en_ligne ? 'Payé en ligne' : (MODES[versement.mode] ?? versement.mode) }}
                    · le {{ new Date(`${versement.recu_le}T00:00:00`).toLocaleDateString('fr-FR') }}<template v-if="versement.heure"> à {{ versement.heure }}</template>
                </DialogDescription>
            </DialogHeader>
            <p v-if="versement.montants?.ticket" class="m-0 text-sm">
                <span class="text-muted-foreground">Voyage (billets) :</span>
                {{ versement.voyage_uuid ? (voyage ?? 'Voyage d’un autre jour') : 'Tous les voyages' }}
            </p>
            <dl class="m-0 divide-y rounded-2xl border text-sm">
                <div v-for="m in MODULES" :key="m.code" class="flex justify-between gap-3 px-3.5 py-2">
                    <dt>{{ m.libelle }}</dt>
                    <dd class="m-0 tabular-nums" :class="versement.montants?.[m.code] ? 'font-medium' : 'text-muted-foreground'">
                        {{ fcfa(versement.montants?.[m.code] ?? 0) }}
                    </dd>
                </div>
                <div class="flex justify-between gap-3 bg-muted/50 px-3.5 py-2 font-semibold">
                    <dt>Montant versé</dt>
                    <dd class="m-0 tabular-nums">{{ fcfa(versement.montant) }}</dd>
                </div>
            </dl>
        </DialogContent>
    </Dialog>
</template>
