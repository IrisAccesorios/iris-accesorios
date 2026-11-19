export class CustomerRegisteredEvent {
  readonly eventId: string;
  readonly customerId: string;
  readonly fullName: string;
  readonly email: string;
  readonly registeredAt: Date;

  constructor(payload: {
    eventId?: string;
    customerId: string;
    fullName: string;
    email: string;
    registeredAt?: Date;
  }) {
    this.eventId = payload.eventId ?? crypto.randomUUID();
    this.customerId = payload.customerId;
    this.fullName = payload.fullName;
    this.email = payload.email;
    this.registeredAt = payload.registeredAt ?? new Date();
  }
}
