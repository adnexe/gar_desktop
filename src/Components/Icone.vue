<script setup lang="ts">
// Icône Material Symbols Rounded (police embarquée) : <Icone nom="home" :taille="18" />
withDefaults(defineProps<{ nom: string; taille?: number }>(), { taille: 20 });
</script>

<template>
    <span class="ms" aria-hidden="true" :style="{ fontSize: `${taille}px` }">{{ nom }}</span>
</template>
