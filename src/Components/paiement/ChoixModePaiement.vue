<script setup lang="ts">
import { useId } from 'vue';
import { Banknote, Smartphone, Wallet } from '@lucide/vue';
import type { ModePaiement } from '@/types/paiement';

// Mobile money : le client paie sur son téléphone avant que le reçu ne sorte.
const MODES = [
    { code: 'especes', libelle: 'Espèces', icone: Banknote, teinte: 'text-emerald-600 dark:text-emerald-400' },
    { code: 'mobile_money', libelle: 'Mobile money', icone: Smartphone, teinte: 'text-orange-600 dark:text-orange-400' },
] as const;

const mode = defineModel<ModePaiement>({ required: true });
const nom = useId();
</script>

<template>
    <section class="shrink-0 rounded-[14px] border carte-douce">
        <p class="m-0 flex items-center gap-2 rounded-t-[13px] border-b bg-muted/50 px-3 py-2 text-sm font-semibold">
            <Wallet class="size-4" /> Mode de paiement
        </p>
        <div role="radiogroup" aria-label="Mode de paiement" class="grid grid-cols-2 gap-3 p-4">
            <label
                v-for="choix in MODES"
                :key="choix.code"
                class="relative flex cursor-pointer items-center justify-center gap-2 rounded-[12px] border px-3 py-2.5 text-sm transition-colors has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50"
                :class="mode === choix.code ? 'border-primary bg-primary/5 font-medium' : 'text-muted-foreground hover:bg-muted/40'"
            >
                <input v-model="mode" type="radio" :name="nom" :value="choix.code" class="sr-only" />
                <component :is="choix.icone" class="size-4 shrink-0" :class="choix.teinte" />
                {{ choix.libelle }}
            </label>
        </div>
    </section>
</template>
