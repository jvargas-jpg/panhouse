export function PanhouseLogo() {
  return <img src="/brand/panhouse-logo.webp" alt="PanHouse Casa Editorial" className="h-auto w-[132px] object-contain" />;
}
export function PanhouseLoader({ label = 'Cargando' }: { label?: string }) {
  return <div className="ph-loader" role="status" aria-label={label}><img src="/brand/panhouse-logo.webp" alt="" aria-hidden="true" className="ph-loader-logo"/></div>;
}
export function BrandFooter() {
  return <footer className="ph-brand-footer"><p>Historias que conectan.</p></footer>;
}
