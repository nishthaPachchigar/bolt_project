import { useEffect, useState } from "react";
import { WebContainer } from '@webcontainer/api';

let webContainerPromise: Promise<WebContainer> | undefined;

function bootWebContainer() {
    if (!webContainerPromise) {
        webContainerPromise = WebContainer.boot().catch((error: unknown) => {
            webContainerPromise = undefined;
            throw error;
        });
    }
    return webContainerPromise;
}

export function useWebContainer() {
    const [webcontainer, setWebcontainer] = useState<WebContainer>();
    const [bootError, setBootError] = useState('');

    useEffect(() => {
        let mounted = true;
        bootWebContainer()
            .then(instance => {
                if (mounted) setWebcontainer(instance);
            })
            .catch(error => {
                console.error('Unable to boot WebContainer:', error);
                setBootError(error instanceof Error ? error.message : String(error));
            });
        return () => { mounted = false; };
    }, []);

    return { webcontainer, bootError };
}
