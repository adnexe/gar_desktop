<script setup lang="ts">
import { ref } from 'vue';
import { LoaderCircle, Sheet } from '@lucide/vue';
import { toast } from 'vue-sonner';
import { Button } from '@/Components/ui/button';
import { useSessionStore } from '@/Stores/session';

type ModuleExport = 'tickets' | 'bagages' | 'courriers' | 'courriers_internationaux';

const props = defineProps<{
    module: ModuleExport;
    date: string;
    // L'agent dont l'écran affiche les opérations : null quand l'écran les
    // montre toutes. L'export reprend ce filtre tel quel, sinon le fichier ne
    // correspondrait pas à ce que la personne a sous les yeux.
    userId?: number | null;
}>();

const session = useSessionStore();
const enCours = ref(false);

const LIBELLES: Record<ModuleExport, string> = {
    tickets: 'ticket',
    bagages: 'bagage',
    courriers: 'courrier',
    courriers_internationaux: 'courrier international',
};

async function exporter() {
    // Le main process refait ce contrôle : ici c'est pour l'affichage, là-bas
    // c'est la règle.
    if (enCours.value || session.role !== 'super_admin' || !session.agenceId) return;

    enCours.value = true;
    try {
        const resultat = await window.api.export.ventes({
            module: props.module,
            agenceId: session.agenceId,
            date: props.date,
            userId: props.userId ?? null,
        });

        if (resultat.motif === 'vide') {
            toast.info(`Aucune opération ${LIBELLES[props.module]} à exporter pour le ${props.date}.`);
            return;
        }

        if (resultat.ok) {
            toast.success(`${resultat.lignes} ligne(s) exportées dans ${resultat.chemin}`);
        }
    } catch (error) {
        const message = error instanceof Error
            ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
            : "L'export a échoué. Réessayez.";
        toast.error(message);
    } finally {
        enCours.value = false;
    }
}
</script>

<template>
    <Button
        v-if="session.role === 'super_admin'"
        variant="outline"
        :disabled="enCours || !session.agenceId"
        @click="exporter"
    >
        <LoaderCircle v-if="enCours" class="animate-spin" />
        <Sheet v-else />
        Exporter Excel
    </Button>
</template>
