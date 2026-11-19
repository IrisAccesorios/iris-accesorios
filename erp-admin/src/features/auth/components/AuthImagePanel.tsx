import Image from "next/image";
import loginPhoto from "@/assets/login/login-iris.jpg";

export default function AuthImagePanel() {
  return (
    <div className="hidden min-w-0 items-center justify-center lg:flex">
      <div className="relative aspect-square w-full max-w-[min(520px,calc(100svh-64px))] overflow-hidden rounded-2xl bg-brand-primary/5">
        <Image
          src={loginPhoto}
          alt=""
          aria-hidden="true"
          fill
          priority
          sizes="(min-width: 1280px) 520px, (min-width: 1024px) 45vw, 1px"
          className="object-cover object-right"
        />
      </div>
    </div>
  );
}
