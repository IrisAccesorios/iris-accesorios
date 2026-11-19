import { NextResponse } from "next/server";
import { API_BASE_URL as PUBLIC_API_BASE_URL } from "@/config/api";

const API_BASE_URL =
  process.env.API_URL ??
  PUBLIC_API_BASE_URL;

export async function GET() {
  try {
    const response = await fetch(
      `${API_BASE_URL}/ecommerce/categories?publishedOnly=true`,
      { cache: "no-store" },
    );

    if (!response.ok) {
      return NextResponse.json(
        { message: "No se pudieron cargar las categorías." },
        { status: response.status },
      );
    }

    return NextResponse.json(await response.json());
  } catch {
    return NextResponse.json(
      { message: "No pudimos conectarnos al servidor." },
      { status: 503 },
    );
  }
}
