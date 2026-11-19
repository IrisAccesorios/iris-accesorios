import Image from "next/image";

export function NotificationsEmptyState() {
  return (
    <div className="flex min-h-[420px] w-full flex-col items-center justify-center px-6 py-12 text-center">
      <Image
        src="/images/notifications-empty.svg"
        alt=""
        width={130}
        height={130}
        aria-hidden="true"
        className="h-auto w-[130px]"
      />

      <h2 className="mt-6 text-xl font-semibold text-[#111111]">
        No tienes notificaciones por ahora
      </h2>

      <p className="mt-8 text-base text-[#555555]">
        Cuando recibas alertas o actualizaciones, aparecerán aquí.
      </p>
    </div>
  );
}