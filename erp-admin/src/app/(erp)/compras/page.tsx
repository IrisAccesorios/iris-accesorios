import ComprasListView from "@/features/compras/components/ComprasListView";

type ComprasPageProps = {
  searchParams: Promise<{
    estado?: string | string[];
  }>;
};

export default async function ComprasPage({ searchParams }: ComprasPageProps) {
  const { estado } = await searchParams;

  
  const showEmptyState = estado === "vacio";

  return <ComprasListView showEmptyState={showEmptyState} />;
}
