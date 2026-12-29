import { computed, ref } from 'vue';
import type { ModePaiement } from '@/types/paiement';

/** Le mode choisi dans un formulaire et, en mobile money, le numéro qui paie. */
export function useModePaiement() {
    const mode = ref<ModePaiement>('especes');
    const telephone = ref('');
    const numero = computed(() => {
        const chiffres = telephone.value.replace(/\D/g, '');

        return chiffres.length > 10 ? chiffres.slice(-10) : chiffres;
    });
    const enLigne = computed(() => mode.value === 'mobile_money');
    /** Faux tant qu'un paiement en ligne n'a pas ses dix chiffres. */
    const complet = computed(() => !enLigne.value || numero.value.length === 10);

    function reinitialiser() {
        mode.value = 'especes';
        telephone.value = '';
    }

    return { mode, telephone, numero, enLigne, complet, reinitialiser };
}
