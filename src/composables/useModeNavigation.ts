import { ref, watch } from 'vue';

// Mode de navigation : menu latéral (par défaut) ou barre flottante en bas de l'écran.
// Le choix est enregistré dans la base locale du poste (il survit à la fermeture de l'app) ;
// localStorage sert de copie rapide pour éviter un clignotement au démarrage.
const CLE = 'adnexe.navigation';
type Mode = 'menu' | 'flottante';

function lireCopie(): Mode {
    try {
        return localStorage.getItem(CLE) === 'flottante' ? 'flottante' : 'menu';
    } catch {
        return 'menu';
    }
}

const mode = ref<Mode>(lireCopie());
let initialise = false;

watch(mode, (valeur) => {
    try { localStorage.setItem(CLE, valeur); } catch { /* stockage indisponible */ }
    if (initialise) void window.api?.config?.definirNavigationMode?.(valeur)?.catch(() => undefined);
});

async function chargerDepuisBase() {
    try {
        const enregistre = await window.api.config.navigationMode();
        if (enregistre === 'flottante' || enregistre === 'menu') mode.value = enregistre;
    } catch {
        // Ancienne version du processus principal ou IPC indisponible : on garde la copie locale.
    } finally {
        initialise = true;
    }
}
void chargerDepuisBase();

export function useModeNavigation() {
    const flottante = {
        get value() { return mode.value === 'flottante'; },
    };
    const basculer = () => { mode.value = mode.value === 'flottante' ? 'menu' : 'flottante'; };
    return { mode, flottante, basculer };
}
