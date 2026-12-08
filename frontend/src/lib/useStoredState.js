import { useEffect, useState } from 'react';

/** useState que se guarda en localStorage (o sessionStorage) para no perder nada al recargar. */
export function useStoredState(key, initialValue, storage = window.localStorage) {
  const [value, setValue] = useState(() => {
    try {
      const raw = storage.getItem(key);
      return raw === null ? initialValue : JSON.parse(raw);
    } catch {
      return initialValue;
    }
  });

  useEffect(() => {
    try {
      if (value === null || value === undefined) storage.removeItem(key);
      else storage.setItem(key, JSON.stringify(value));
    } catch {
      // Almacenamiento lleno o bloqueado: la app sigue funcionando sin guardar.
    }
  }, [key, value, storage]);

  return [value, setValue];
}
