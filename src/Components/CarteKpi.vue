<script setup lang="ts">
// Indicateur de la charte : libellé + note en haut, grand chiffre 52 px, unité.
defineProps<{ libelle: string; note?: string; valeur: string | number; unite?: string }>();
</script>

<template>
    <div class="flex flex-col gap-3.5 rounded-[20px] border carte-douce bg-card px-[22px] py-5" style="border-color: oklch(0.9 0 0)">
        <div class="flex justify-between gap-3 text-sm text-muted-foreground"><span>{{ libelle }}</span><span v-if="note">{{ note }}</span></div>
        <div class="flex items-baseline gap-2">
            <span class="text-[52px] font-bold leading-[1.05] tracking-[-0.02em]">{{ valeur }}</span>
            <span v-if="unite" class="text-sm text-muted-foreground">{{ unite }}</span>
        </div>
    </div>
</template>
