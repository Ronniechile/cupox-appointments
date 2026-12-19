// Catálogo de negocios que reciben reservas en Cupox.
// Para sumar un negocio nuevo basta con agregarlo a esta lista.

export type Service = {
  id: string;
  name: string;
  description: string;
  durationMinutes: number;
  priceCLP: number; // 0 = sin costo
};

// Horario por día de la semana (0 = domingo … 6 = sábado). null = cerrado.
export type DayHours = { open: string; close: string } | null;

export type Business = {
  id: string;
  name: string;
  sector: "belleza" | "automotriz" | "salud";
  sectorLabel: string;
  tagline: string;
  address: string;
  timezone: string;
  slotStepMinutes: number;
  hours: DayHours[];
  services: Service[];
};

export const BOOKING_WINDOW_DAYS = 30;
export const MIN_LEAD_MINUTES = 60;

export const businesses: Business[] = [
  {
    id: "estudio-malva",
    name: "Estudio Malva",
    sector: "belleza",
    sectorLabel: "Centro de belleza",
    tagline: "Peluquería, color y cuidado de uñas",
    address: "Av. Italia 1452, Ñuñoa",
    timezone: "America/Santiago",
    slotStepMinutes: 15,
    hours: [
      null,
      { open: "10:00", close: "19:30" },
      { open: "10:00", close: "19:30" },
      { open: "10:00", close: "19:30" },
      { open: "10:00", close: "20:30" },
      { open: "10:00", close: "20:30" },
      { open: "10:00", close: "16:00" },
    ],
    services: [
      { id: "corte-brushing", name: "Corte y brushing", description: "Lavado, corte a tijera y secado con forma.", durationMinutes: 45, priceCLP: 18900 },
      { id: "coloracion", name: "Coloración completa", description: "Color de raíz a puntas con matizado.", durationMinutes: 120, priceCLP: 46500 },
      { id: "manicure", name: "Manicure semipermanente", description: "Limado, cutícula y esmalte de larga duración.", durationMinutes: 60, priceCLP: 14900 },
      { id: "limpieza-facial", name: "Limpieza facial profunda", description: "Extracción, exfoliación y mascarilla hidratante.", durationMinutes: 75, priceCLP: 29900 },
    ],
  },
  {
    id: "automotora-cordillera",
    name: "Automotora Cordillera",
    sector: "automotriz",
    sectorLabel: "Automotora y taller",
    tagline: "Venta, mantención y revisiones",
    address: "Av. Vicuña Mackenna 7120, La Florida",
    timezone: "America/Santiago",
    slotStepMinutes: 30,
    hours: [
      null,
      { open: "09:00", close: "18:00" },
      { open: "09:00", close: "18:00" },
      { open: "09:00", close: "18:00" },
      { open: "09:00", close: "18:00" },
      { open: "09:00", close: "18:00" },
      { open: "09:00", close: "13:30" },
    ],
    services: [
      { id: "test-drive", name: "Prueba de manejo", description: "Conduce el modelo que te interesa junto a un asesor.", durationMinutes: 30, priceCLP: 0 },
      { id: "cambio-aceite", name: "Cambio de aceite y filtro", description: "Aceite sintético, filtro y revisión de niveles.", durationMinutes: 60, priceCLP: 38500 },
      { id: "mantencion-10k", name: "Mantención 10.000 km", description: "Pauta del fabricante, frenos, luces y escáner.", durationMinutes: 90, priceCLP: 64990 },
      { id: "pre-revision", name: "Pre revisión técnica", description: "Chequeo de gases, frenos y alineación antes de la PRT.", durationMinutes: 60, priceCLP: 22000 },
    ],
  },
  {
    id: "centro-medico-aromos",
    name: "Centro Médico Los Aromos",
    sector: "salud",
    sectorLabel: "Centro médico",
    tagline: "Consultas, especialidades y exámenes",
    address: "Los Militares 5890, Las Condes",
    timezone: "America/Santiago",
    slotStepMinutes: 15,
    hours: [
      null,
      { open: "08:30", close: "20:00" },
      { open: "08:30", close: "20:00" },
      { open: "08:30", close: "20:00" },
      { open: "08:30", close: "20:00" },
      { open: "08:30", close: "19:00" },
      { open: "09:00", close: "14:00" },
    ],
    services: [
      { id: "medicina-general", name: "Medicina general", description: "Consulta presencial con médico general.", durationMinutes: 30, priceCLP: 26500 },
      { id: "pediatria", name: "Pediatría", description: "Control sano o consulta por morbilidad.", durationMinutes: 30, priceCLP: 31000 },
      { id: "dermatologia", name: "Dermatología", description: "Evaluación de piel, lunares y tratamientos.", durationMinutes: 45, priceCLP: 38900 },
      { id: "toma-muestras", name: "Toma de muestras", description: "Exámenes de sangre y orina. Requiere orden médica.", durationMinutes: 15, priceCLP: 4500 },
    ],
  },
];

export function findBusiness(id: string | null | undefined) {
  return businesses.find((b) => b.id === id);
}

export function findService(business: Business, id: string | null | undefined) {
  return business.services.find((s) => s.id === id);
}
