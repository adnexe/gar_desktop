<script setup lang="ts">
import { useSessionStore } from '@/Stores/session';
import Versement from '@/Views/Versement.vue';
import VersementGare from '@/Views/VersementGare.vue';

// Un agent de la gare verse ; le super administrateur, sans caisse, consulte.
const session = useSessionStore();
</script>

<template>
    <Versement v-if="session.agentId" />
    <VersementGare v-else />
</template>
