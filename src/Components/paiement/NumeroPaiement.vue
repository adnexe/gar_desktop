<script setup lang="ts">
import { useId } from 'vue';
import { Input } from '@/Components/ui/input';
import { Label } from '@/Components/ui/label';

const telephone = defineModel<string>({ required: true });
const id = useId();
</script>

<template>
    <div class="grid gap-1.5">
        <Label :for="id">Numéro mobile money du client</Label>
        <Input :id="id" v-model="telephone" type="tel" inputmode="tel" maxlength="20" placeholder="Ex : 0700000000" />
        <p class="m-0 text-xs text-muted-foreground">Le client paie sur son téléphone ; le reçu s'imprime une fois payé.</p>
    </div>
</template>
