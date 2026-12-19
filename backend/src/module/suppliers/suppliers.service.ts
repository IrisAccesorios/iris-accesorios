import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { Supplier } from './entities/supplier.entity';
import {
  SupplierPurchase,
  PurchaseStatus,
} from './entities/supplier-purchase.entity';
import {
  CreateSupplierDto,
  SV_PHONE_REGEX,
  normalizeSalvadoranPhoneValue,
} from './dto/create-supplier.dto';
import { UpdateSupplierDto } from './dto/update-supplier.dto';
import { SupplierQueryDto } from './dto/supplier-query.dto';
import { SupplierResponseDto } from './dto/supplier-response.dto';

export interface PaginatedSuppliersResult {
  data: SupplierResponseDto[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const OPTIONAL_SUPPLIER_FIELDS = [
  'contactName',
  'phone',
  'email',
  'address',
  'nrc',
  'taxpayerType',
  'nit',
  'economicActivity',
] as const;

@Injectable()
export class SuppliersService {
  constructor(
    @InjectRepository(Supplier)
    private readonly supplierRepository: Repository<Supplier>,
    @InjectRepository(SupplierPurchase)
    private readonly purchaseRepository: Repository<SupplierPurchase>,
  ) {}

  private sanitizeOptionalField(
    field: (typeof OPTIONAL_SUPPLIER_FIELDS)[number],
    rawValue: unknown,
  ): string | null | undefined {
    if (rawValue === undefined) return undefined;
    if (rawValue === null) return null;
    if (typeof rawValue !== 'string') {
      throw new BadRequestException(`El campo ${field} debe ser texto o null`);
    }
    const trimmed = rawValue.trim();
    if (!trimmed) return null;

    if (field === 'email') return trimmed.toLowerCase();
    if (field === 'taxpayerType') return trimmed.toUpperCase();
    if (field === 'phone') {
      if (!SV_PHONE_REGEX.test(trimmed)) {
        throw new BadRequestException(
          'El teléfono debe tener un formato válido de El Salvador',
        );
      }
      return normalizeSalvadoranPhoneValue(trimmed);
    }
    return trimmed;
  }

  private sanitizeRequiredName(rawName: unknown): string {
    if (typeof rawName !== 'string') {
      throw new BadRequestException('El nombre comercial es obligatorio');
    }
    const trimmed = rawName.trim();
    if (trimmed.length < 2 || trimmed.length > 150) {
      throw new BadRequestException(
        'El nombre comercial debe tener entre 2 y 150 caracteres',
      );
    }
    return trimmed;
  }

  async findAll(queryDto: SupplierQueryDto): Promise<PaginatedSuppliersResult> {
    const { page = 1, limit = 10, search } = queryDto;
    const skip = (page - 1) * limit;

    const query = this.supplierRepository.createQueryBuilder('supplier');

    if (typeof search === 'string' && search.trim().length > 0) {
      const escaped = search.trim().replace(/[\\%_]/g, '\\$&');
      query.where(
        `(supplier.name ILIKE :search ESCAPE '\\' OR supplier.contactName ILIKE :search ESCAPE '\\' OR supplier.nit ILIKE :search ESCAPE '\\' OR supplier.nrc ILIKE :search ESCAPE '\\')`,
        { search: `%${escaped}%` },
      );
    }

    query.orderBy('supplier.createdAt', 'DESC');
    query.take(limit).skip(skip);

    const [suppliers, total] = await query.getManyAndCount();
    const totalPages = Math.ceil(total / limit) || 0;

    return {
      data: suppliers.map((supplier) =>
        SupplierResponseDto.fromEntity(supplier),
      ),
      total,
      page,
      limit,
      totalPages,
    };
  }

  async findOne(id: string): Promise<SupplierResponseDto> {
    const supplier = await this.supplierRepository.findOne({ where: { id } });
    if (!supplier) {
      throw new NotFoundException(`Proveedor con id ${id} no encontrado`);
    }
    return SupplierResponseDto.fromEntity(supplier);
  }

  async create(
    createSupplierDto: CreateSupplierDto,
  ): Promise<SupplierResponseDto> {
    const normalizedName = this.sanitizeRequiredName(createSupplierDto.name);

    const existing = await this.supplierRepository
      .createQueryBuilder('supplier')
      .where('LOWER(supplier.name) = LOWER(:name)', {
        name: normalizedName,
      })
      .getOne();

    if (existing) {
      throw new ConflictException(
        `Ya existe un proveedor con el nombre "${normalizedName}"`,
      );
    }

    const payload: Partial<Supplier> = {
      name: normalizedName,
      contactName:
        this.sanitizeOptionalField(
          'contactName',
          createSupplierDto.contactName,
        ) ?? null,
      phone:
        this.sanitizeOptionalField('phone', createSupplierDto.phone) ?? null,
      email:
        this.sanitizeOptionalField('email', createSupplierDto.email) ?? null,
      address:
        this.sanitizeOptionalField('address', createSupplierDto.address) ??
        null,
      nrc: this.sanitizeOptionalField('nrc', createSupplierDto.nrc) ?? null,
      taxpayerType:
        this.sanitizeOptionalField(
          'taxpayerType',
          createSupplierDto.taxpayerType,
        ) ?? null,
      nit: this.sanitizeOptionalField('nit', createSupplierDto.nit) ?? null,
      economicActivity:
        this.sanitizeOptionalField(
          'economicActivity',
          createSupplierDto.economicActivity,
        ) ?? null,
    };

    const supplier = this.supplierRepository.create(payload);
    const saved = await this.supplierRepository.save(supplier);
    return SupplierResponseDto.fromEntity(saved);
  }

  async update(
    id: string,
    updateSupplierDto: UpdateSupplierDto,
  ): Promise<SupplierResponseDto> {
    const supplier = await this.supplierRepository.findOne({ where: { id } });
    if (!supplier) {
      throw new NotFoundException(`Proveedor con id ${id} no encontrado`);
    }

    if (updateSupplierDto.name !== undefined) {
      const normalizedName = this.sanitizeRequiredName(updateSupplierDto.name);
      if (normalizedName.toLowerCase() !== supplier.name.toLowerCase()) {
        const duplicate = await this.supplierRepository
          .createQueryBuilder('supplier')
          .where('LOWER(supplier.name) = LOWER(:name)', {
            name: normalizedName,
          })
          .andWhere('supplier.id != :id', { id })
          .getOne();

        if (duplicate) {
          throw new ConflictException(
            `Ya existe otro proveedor con el nombre "${normalizedName}"`,
          );
        }
      }
      supplier.name = normalizedName;
    }

    for (const field of OPTIONAL_SUPPLIER_FIELDS) {
      const incoming = updateSupplierDto[field];
      if (incoming !== undefined) {
        supplier[field] = this.sanitizeOptionalField(field, incoming) ?? null;
      }
    }

    const updated = await this.supplierRepository.save(supplier);
    return SupplierResponseDto.fromEntity(updated);
  }

  async hasActivePurchases(supplierId: string): Promise<boolean> {
    const activeCount = await this.purchaseRepository.count({
      where: {
        supplierId,
        status: In([PurchaseStatus.PENDING, PurchaseStatus.RECEIVED]),
      },
    });
    return activeCount > 0;
  }

  async remove(id: string): Promise<SupplierResponseDto> {
    const supplier = await this.supplierRepository.findOne({ where: { id } });
    if (!supplier) {
      throw new NotFoundException(`Proveedor con id ${id} no encontrado`);
    }

    const activePurchases = await this.hasActivePurchases(id);
    if (activePurchases) {
      throw new ConflictException(
        'No se puede eliminar el proveedor porque tiene compras activas en estado Pendiente o Recibida',
      );
    }

    const softRemoved = await this.supplierRepository.softRemove(supplier);
    return SupplierResponseDto.fromEntity(softRemoved);
  }
}
