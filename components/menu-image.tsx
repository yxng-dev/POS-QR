export function MenuImage({ src }: { src: string }) {
  // Uploads are resized before Storage; lazy loading also covers external URLs.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="menu-image" src={src} alt="" loading="lazy" decoding="async" />;
}
