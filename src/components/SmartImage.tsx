import { useEffect, useState } from 'react';
import type { ImgHTMLAttributes } from 'react';
import { getResolvedImage, loadImage } from '../utils/assets';
import type { ImageName } from '../utils/assets';

interface SmartImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'name'> {
  name: ImageName;
}

/**
 * Mostra /public/images/<name>.png. Se o arquivo não existir ou falhar,
 * usa automaticamente o SVG estilizado de fallback (nunca aparece imagem quebrada).
 * Ao trocar de `name`, mantém a imagem anterior até a nova estar pronta (sem piscar).
 */
export default function SmartImage({ name, alt = '', className, style, ...rest }: SmartImageProps) {
  const [src, setSrc] = useState<string | null>(() => getResolvedImage(name)?.url ?? null);

  useEffect(() => {
    let cancelled = false;
    const cached = getResolvedImage(name);
    if (cached) {
      setSrc(cached.url);
      return undefined;
    }
    loadImage(name).then((r) => {
      if (!cancelled) setSrc(r.url);
    });
    return () => {
      cancelled = true;
    };
  }, [name]);

  if (!src) {
    return <span className={className} style={{ display: 'inline-block', minWidth: 24, minHeight: 24, ...style }} aria-hidden="true" />;
  }
  return (
    <img
      {...rest}
      src={src}
      alt={alt}
      className={className}
      style={style}
      draggable={false}
      onContextMenu={(e: { preventDefault(): void }) => e.preventDefault()}
    />
  );
}
