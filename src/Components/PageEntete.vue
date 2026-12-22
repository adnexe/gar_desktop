<script setup lang="ts">
// En-tête de page de la charte : titre 48 px + description, actions à droite (elles passent
// à la ligne sur les petits écrans au lieu de déborder).
defineProps<{ titre: string; description?: string }>();
</script>

<template>
    <div class="flex flex-wrap items-end gap-5 pt-4">
        <div class="flex flex-[1_0_auto] flex-col gap-2">
            <h1 class="m-0 text-5xl font-normal leading-none tracking-[-0.025em]">{{ titre }}</h1>
            <span v-if="description" class="text-[15px] text-muted-foreground">{{ description }}</span>
        </div>
        <div v-if="$slots.default" class="flex flex-wrap items-center gap-2">
            <slot />
        </div>
    </div>
</template>
