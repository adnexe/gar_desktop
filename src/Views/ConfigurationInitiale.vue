<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { RefreshCw } from '@lucide/vue';
import { Button } from '@/Components/ui/button';
import { Input } from '@/Components/ui/input';
import AppLogoIcon from '@/Components/AppLogoIcon.vue';
import { Label } from '@/Components/ui/label';
import { useConfigStore } from '@/Stores/config';

const reference = ref('');
const codePoste = ref('');
const adminUrl = ref('');
const chargementAdresse = ref(true);
const enCours = ref(false);
const erreur = ref('');
const messageLicence = ref('');
const licenceBloquee = ref(false);
const config = useConfigStore();
const router = useRouter();

onMounted(async () => {
    try {
        adminUrl.value = await window.api.config.adresseAdmin();
    } catch (e) {
        erreur.value = messageErreurConfiguration(e);
    } finally {
        chargementAdresse.value = false;
    }
});

async function valider() {
    if (enCours.value || chargementAdresse.value || !adminUrl.value.trim() || !reference.value.trim() || !codePoste.value.trim()) return;

    enCours.value = true;
    erreur.value = '';
    messageLicence.value = '';
    licenceBloquee.value = false;

    try {
        adminUrl.value = await window.api.config.enregistrerAdresseAdmin(adminUrl.value);
        const referenceAgence = reference.value.trim().toUpperCase();
        const code = normaliserCodePoste(codePoste.value);
        const licence = await config.reclamerLicence(referenceAgence, 'poste-caisse', code);

        if (!licence.ok) {
            licenceBloquee.value = true;
            messageLicence.value = licence.message || "Aucune licence disponible pour cette agence.";
            return;
        }

        messageLicence.value = licence.message;
        await config.configurer(referenceAgence, 'poste-caisse', code);
        router.push({ name: 'connexion' });
    } catch (e) {
        // Le message de succès de la licence (ci-dessus) ne doit pas rester
        // affiché en même temps qu'une erreur survenue après coup (bootstrap) :
        // sinon on voit "licence active" et l'erreur en même temps, trompeur.
        messageLicence.value = '';
        licenceBloquee.value = false;
        erreur.value = messageErreurConfiguration(e);
    } finally {
        enCours.value = false;
    }
}

function normaliserCodePoste(valeur: string) {
    return valeur.trim().padStart(3, '0');
}

// L'erreur traverse l'IPC Electron : le message d'origine (déjà précis,
// voir BootstrapService.messageErreurBootstrap) survit dans e.message, mais
// préfixé par Electron ("Error invoking remote method ...: Error: ...").
function messageErreurConfiguration(e: unknown): string {
    if (!(e instanceof Error)) {
        return "Référence agence introuvable, agence désactivée, ou pas de connexion internet pour ce premier réglage.";
    }

    return e.message
        .replace(/^Error invoking remote method '[^']+': Error: /, '')
        .replace(/^Error invoking remote method "[^"]+": Error: /, '');
}

</script>

<template>
    <div class="flex min-h-screen items-center justify-center overflow-y-auto bg-muted/30 p-4">
        <form class="w-full max-w-md space-y-5 rounded-[20px] border carte-douce bg-background p-8 shadow-sm" @submit.prevent="valider">
            <div class="flex flex-col items-center gap-2 text-center">
                <div class="flex aspect-square size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                    <AppLogoIcon class="size-8" />
                </div>
                <h1 class="text-lg font-semibold">Configuration de l'agence</h1>
                <p class="text-sm font-medium text-muted-foreground">Adnexe Transport</p>
                <p class="text-sm text-muted-foreground">
                    Saisissez la référence de l'agence et le numéro de poste indiqué sur la licence.
                    Une connexion internet est nécessaire uniquement pour cette première étape.
                </p>
            </div>

            <div class="space-y-1.5">
                <Label for="admin_url">Adresse admin</Label>
                <Input id="admin_url" v-model="adminUrl" type="url" required placeholder="https://admin.exemple.com" :disabled="enCours || chargementAdresse" autocomplete="url" />
            </div>

            <div class="space-y-1.5">
                <Label for="reference">Référence agence</Label>
                <Input id="reference" v-model="reference" placeholder="AG-XXXXXX" :disabled="enCours" autofocus />
            </div>

            <div class="space-y-1.5">
                <Label for="code_poste">Numéro de poste</Label>
                <Input id="code_poste" v-model="codePoste" placeholder="Ex : 001" maxlength="10" :disabled="enCours" />
            </div>

            <p v-if="erreur" class="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{{ erreur }}</p>
            <div v-if="licenceBloquee" class="space-y-3 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
                <p class="font-medium text-destructive">Licence requise</p>
                <p class="text-muted-foreground">{{ messageLicence }}</p>
                <Button type="button" variant="outline" class="w-full" :disabled="enCours" @click="valider">
                    <RefreshCw :class="['size-4', enCours ? 'animate-spin' : '']" />
                    Récupérer une licence
                </Button>
            </div>
            <p v-else-if="messageLicence" class="rounded-md bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                {{ messageLicence }}
            </p>

            <Button type="submit" class="w-full" :disabled="enCours || chargementAdresse || !adminUrl.trim() || !reference.trim() || !codePoste.trim()">
                <RefreshCw v-if="enCours" class="size-4 animate-spin" />
                {{ enCours ? 'Vérification…' : 'Configurer cet appareil' }}
            </Button>

        </form>
    </div>
</template>
