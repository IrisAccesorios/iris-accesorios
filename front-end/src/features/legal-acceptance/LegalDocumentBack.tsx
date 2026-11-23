"use client";

import { useRouter } from "next/navigation";
import { getLegalReturnPath } from "./legal-navigation";

export default function LegalDocumentBack() {
  const router = useRouter();

  function goBack() {
    const origin = new URLSearchParams(window.location.search).get("from");
    const destination = getLegalReturnPath(origin);

    if (destination) router.replace(destination);
    else if (window.history.length > 1) router.back();
    else router.push("/");
  }

  return (
    <button
      type="button"
      onClick={goBack}
      className="inline-flex h-11 min-w-28 items-center justify-center rounded-md px-5 text-sm font-semibold text-brand-primary transition hover:bg-brand-action-secondary-hover"
    >
      Volver
    </button>
  );
}
