import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { Dialog } from '../design-system/Dialog';
import { updateProfile } from '../auth/authApi';
import { meQueryKey } from '../auth/useAuth';
import type { Usuario } from '../types/api';

export function ProfileAvatar({ name, photo }: { name: string; photo?: string | null }) {
  return <span className="cd-avatar">{photo ? <img src={photo} alt="" /> : <span>{name.trim().split(/\s+/).slice(0, 2).map(n => n[0]).join('').toUpperCase()}</span>}</span>;
}

async function preparePhoto(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Elige una imagen JPG, PNG o WebP.');
  if (file.size > 8 * 1024 * 1024) throw new Error('La imagen debe pesar menos de 8 MB.');
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('No pudimos abrir esa imagen. Prueba con otra.'); });
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No pudimos preparar la foto. Inténtalo de nuevo.');
    const side = Math.min(bitmap.width, bitmap.height);
    ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
    return canvas.toDataURL('image/webp', .85);
  } finally { bitmap.close(); }
}

export function CommercialProfileEditor({ user, onClose, onSaved }: { user: Usuario; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(user.nombre);
  const [photo, setPhoto] = useState(user.avatarUrl ?? null);
  const [photoError, setPhotoError] = useState('');
  const [processing, setProcessing] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const save = useMutation({ mutationFn: () => updateProfile({ nombre: name.trim(), avatarUrl: photo }), onSuccess: result => {
    queryClient.setQueryData(meQueryKey, result.user); onSaved(); onClose();
  } });
  const busy = processing || save.isPending;
  function submit(event: FormEvent) { event.preventDefault(); if (!busy && name.trim().length >= 2) save.mutate(); }
  return <Dialog title="Editar mi perfil" subtitle="Personaliza cómo apareces en Panhouse." onClose={() => { if (!busy) onClose(); }} busy={busy} className="cw-profile-dialog">
    <form onSubmit={submit} className="cw-profile-form">
      <div className="cw-photo-editor"><ProfileAvatar name={name || user.nombre} photo={photo} /><div><button type="button" className="cd-secondary" disabled={busy} onClick={() => fileInput.current?.click()}>Cambiar foto</button><p>JPG, PNG o WebP · Hasta 8 MB</p>{photo && <button className="cw-text-button" type="button" disabled={busy} onClick={() => { setPhoto(null); setPhotoError(''); }}>Quitar foto</button>}</div></div>
      <input ref={fileInput} className="sr-only" tabIndex={-1} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Foto de perfil" disabled={busy} onChange={async event => {
        const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
        setPhotoError(''); setProcessing(true);
        try { setPhoto(await preparePhoto(file)); } catch (error) { setPhotoError(error instanceof Error ? error.message : 'No pudimos preparar la imagen.'); } finally { setProcessing(false); }
      }} />
      {processing && <p role="status">Preparando tu foto…</p>}{photoError && <p className="cw-form-error" role="alert">{photoError}</p>}
      <label className="cw-profile-field" htmlFor="commercial-profile-name">Nombre para mostrar<input id="commercial-profile-name" autoComplete="name" value={name} onChange={e => setName(e.target.value)} required minLength={2} maxLength={100} disabled={busy} /></label>
      <div className="cw-profile-email"><span>Correo de la cuenta</span><p>{user.email}</p></div>
      {save.isError && <p className="cw-form-error" role="alert">{save.error instanceof Error ? save.error.message : 'No se pudo guardar tu perfil. Inténtalo nuevamente.'}</p>}
      <div className="cw-profile-actions"><button type="button" className="cd-secondary" onClick={onClose} disabled={busy}>Cancelar</button><button className="cd-primary" type="submit" disabled={busy || name.trim().length < 2}>{save.isPending ? 'Guardando…' : 'Guardar cambios'}</button></div>
    </form>
  </Dialog>;
}
