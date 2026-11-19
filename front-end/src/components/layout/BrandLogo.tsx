import Image from "next/image";

export default function BrandLogo({ priority = false }: { priority?: boolean }) {
  return (
    <Image
      src="/iris-accesorios.png"
      alt="IRIS Accesorios"
      width={1024}
      height={1536}
      sizes="76px"
      className="h-[48px] w-[76px] max-w-full object-cover object-[center_45%]"
      priority={priority}
    />
  );
}
