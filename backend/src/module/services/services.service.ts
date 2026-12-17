import {
  Injectable,
  ConflictException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Brackets, IsNull } from 'typeorm';
import { PosService } from './entities/pos-service.entity';
import { ServiceStatus } from './enums/service-status.enum';
import { CreatePosServiceDto } from './dto/create-pos-service.dto';
import { UpdatePosServiceDto } from './dto/update-pos-service.dto';
import { GetPosServicesQueryDto } from './dto/get-pos-services-query.dto';
import { PosServiceResponseDto } from './dto/pos-service-response.dto';
import {
  PaginatedResponseDto,
  createPaginatedResponse,
} from '../../common/dto/paginated-response.dto';

@Injectable()
export class PosServicesService {
  private readonly logger = new Logger(PosServicesService.name);

  constructor(
    @InjectRepository(PosService)
    private readonly posServiceRepository: Repository<PosService>,
  ) {}

  async findAll(
    queryDto: GetPosServicesQueryDto,
  ): Promise<PaginatedResponseDto<PosServiceResponseDto>> {
    const { limit = 20, page = 1, search, status } = queryDto;
    const skip = (page - 1) * limit;

    const query = this.posServiceRepository
      .createQueryBuilder('s')
      .where('s.deleted_at IS NULL');

    // Estado por defecto: ACTIVE
    const targetStatus = status ?? ServiceStatus.ACTIVE;
    query.andWhere('s.status = :status', { status: targetStatus });

    if (search && search.trim().length > 0) {
      const searchTerm = `%${search.trim()}%`;
      query.andWhere(
        new Brackets((qb) => {
          qb.where('s.name ILIKE :q', { q: searchTerm }).orWhere(
            's.description ILIKE :q',
            { q: searchTerm },
          );
        }),
      );
    }

    query.orderBy('s.name', 'ASC');
    query.skip(skip).take(limit);

    const [services, total] = await query.getManyAndCount();
    const data = services.map((s) => PosServiceResponseDto.fromEntity(s));

    return createPaginatedResponse(data, total, page, limit);
  }

  async create(createDto: CreatePosServiceDto): Promise<PosServiceResponseDto> {
    const { name, description, status = ServiceStatus.ACTIVE } = createDto;
    const trimmedName = name.trim();

    // Verificación de duplicados por nombre insensible a mayúsculas
    const existing = await this.posServiceRepository
      .createQueryBuilder('s')
      .where('LOWER(s.name) = LOWER(:name)', { name: trimmedName })
      .andWhere('s.deleted_at IS NULL')
      .getOne();

    if (existing) {
      throw new ConflictException(
        `Ya existe un servicio registrado con el nombre "${trimmedName}"`,
      );
    }

    const serviceEntity = this.posServiceRepository.create({
      name: trimmedName,
      description: description?.trim() ?? null,
      status,
    });

    const savedService = await this.posServiceRepository.save(serviceEntity);
    this.logger.log(
      `Servicio POS registrado correctamente con ID ${savedService.id}`,
    );

    return PosServiceResponseDto.fromEntity(savedService);
  }

  async update(
    id: string,
    updateDto: UpdatePosServiceDto,
  ): Promise<PosServiceResponseDto> {
    const service = await this.posServiceRepository.findOne({
      where: { id, deletedAt: IsNull() },
    });

    if (!service) {
      throw new NotFoundException(`Servicio con ID ${id} no encontrado`);
    }

    if (updateDto.name !== undefined) {
      const trimmedName = updateDto.name.trim();
      const existing = await this.posServiceRepository
        .createQueryBuilder('s')
        .where('LOWER(s.name) = LOWER(:name)', { name: trimmedName })
        .andWhere('s.id != :id', { id })
        .andWhere('s.deleted_at IS NULL')
        .getOne();

      if (existing) {
        throw new ConflictException(
          `Ya existe otro servicio registrado con el nombre "${trimmedName}"`,
        );
      }
      service.name = trimmedName;
    }

    if (updateDto.description !== undefined) {
      service.description = updateDto.description?.trim() ?? null;
    }

    if (updateDto.status !== undefined) {
      service.status = updateDto.status;
    }

    const updated = await this.posServiceRepository.save(service);
    this.logger.log(
      `Servicio POS actualizado correctamente con ID ${updated.id}`,
    );

    return PosServiceResponseDto.fromEntity(updated);
  }

  async remove(id: string): Promise<void> {
    const service = await this.posServiceRepository.findOne({
      where: { id, deletedAt: IsNull() },
    });

    if (!service) {
      throw new NotFoundException(`Servicio con ID ${id} no encontrado`);
    }

    await this.posServiceRepository.softDelete(id);
    this.logger.log(`Servicio POS eliminado lógicamente con ID ${id}`);
  }
}
