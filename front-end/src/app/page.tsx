import CmsHomeHero from "@/components/home/CmsHomeHero";
import CmsServicesSection from "@/components/home/CmsServicesSection";
import HomeProductShowcase from "@/components/home/HomeProductShowcase";
import WhyChooseUs from "@/components/home/WhyChooseUs";

export default function Home() {
  return (
    <main className="min-h-[60vh] bg-brand-surface pb-6 sm:pb-10">
      <CmsHomeHero />

      <HomeProductShowcase />

      <WhyChooseUs />

      <CmsServicesSection />
    </main>
  );
}
