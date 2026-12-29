<script setup lang="ts">
// Indicateur de la charte : libellé + note en haut, grand chiffre 52 px, unité.
// `compacte` : pour aligner beaucoup de cartes, la note passe sous le chiffre et
// le chiffre suit la largeur de la carte.
defineProps<{ libelle: string; note?: string; valeur: string | number; unite?: string; compacte?: boolean }>();
</script>

<template>
    <div class="flex flex-col rounded-[20px] border carte-douce bg-card" :class="compacte ? 'gap-2 px-4 py-4' : 'gap-3.5 px-[22px] py-5'" :style="{ borderColor: 'oklch(0.9 0 0)', containerType: compacte ? 'inline-size' : undefined }">
        <div class="flex justify-between gap-3 text-sm text-muted-foreground"><span :class="{ truncate: compacte }">{{ libelle }}</span><span v-if="note && !compacte">{{ note }}</span></div>
        <div class="flex items-baseline whitespace-nowrap" :class="compacte ? 'gap-1' : 'gap-2'">
            <span class="font-bold leading-[1.05] tracking-[-0.02em]" :class="compacte ? 'text-[clamp(22px,17cqi,44px)]' : 'text-[52px]'">{{ valeur }}</span>
            <span v-if="unite" class="text-muted-foreground" :class="compacte ? 'text-xs' : 'text-sm'">{{ unite }}</span>
        </div>
        <span v-if="note && compacte" class="truncate text-xs text-muted-foreground">{{ note }}</span>
    </div>
</template>
