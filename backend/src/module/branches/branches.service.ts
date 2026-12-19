import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Branch } from './entities/branch.entity';
import { Department } from './entities/department.entity';
import { District } from './entities/district.entity';
import { BranchQueryDto } from './dto/branch-query.dto';
import { PublicBranchResponseDto } from './dto/public-branch-response.dto';
import { AdminBranchQueryDto } from './dto/admin-branch-query.dto';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';
import { BranchAudit } from './entities/branch-audit.entity';

@Injectable()
export class BranchesService {
  constructor(
    @InjectRepository(Branch)
    private readonly branchRepository: Repository<Branch>,
    @InjectRepository(Department)
    private readonly departmentRepository: Repository<Department>,
    @InjectRepository(District)
    private readonly districtRepository: Repository<District>,
  ) {}

  async findAll(): Promise<Branch[]> {
    return await this.branchRepository.find({
      relations: ['department', 'district'],
    });
  }

  async findAllAdmin(filters: AdminBranchQueryDto = {}): Promise<Branch[]> {
    const where: { isActive?: boolean; allowsPickup?: boolean } = {};
    if (filters.isActive !== undefined) where.isActive = filters.isActive;
    if (filters.allowsPickup !== undefined)
      where.allowsPickup = filters.allowsPickup;
    return this.branchRepository.find({
      where,
      relations: ['department', 'district'],
      order: { name: 'ASC' },
    });
  }

  private snapshot(branch: Branch): Record<string, unknown> {
    return {
      code: branch.code,
      name: branch.name,
      address: branch.address,
      phone: branch.phone,
      departmentId: branch.departmentId,
      districtId: branch.districtId,
      isActive: branch.isActive,
      allowsPickup: branch.allowsPickup,
    };
  }

  private async validateResultingBranch(
    branch: Partial<Branch>,
  ): Promise<void> {
    const hasDepartment = branch.departmentId != null;
    const hasDistrict = branch.districtId != null;
    if (hasDepartment !== hasDistrict) {
      throw new BadRequestException({
        code: 'INVALID_LOCATION',
        message:
          'departmentId y districtId deben estar ambos configurados o ambos ausentes',
      });
    }
    if (hasDepartment && hasDistrict) {
      await this.validateDepartmentDistrict(
        branch.departmentId!,
        branch.districtId!,
      );
    }
    if (
      branch.allowsPickup &&
      (!branch.address?.trim() || !hasDepartment || !hasDistrict)
    ) {
      throw new BadRequestException({
        code: 'PICKUP_ADDRESS_REQUIRED',
        message:
          'Para habilitar retiro en tienda debe registrar dirección, departamento y distrito válidos',
      });
    }
  }

  private rethrowBranchConflict(error: unknown): never {
    const dbError = error as { code?: string; driverError?: { code?: string } };
    if (dbError?.code === '23505' || dbError?.driverError?.code === '23505') {
      throw new ConflictException({
        code: 'BRANCH_CODE_DUPLICATE',
        message: 'El código de sucursal ya existe',
      });
    }
    throw error;
  }

  async createAdmin(dto: CreateBranchDto, actorId: string): Promise<Branch> {
    const code = dto.code.trim().toUpperCase();
    const branch = this.branchRepository.create({
      code,
      name: dto.name.trim(),
      address: dto.address?.trim() || null,
      phone: dto.phone?.trim() || null,
      departmentId: dto.departmentId,
      districtId: dto.districtId,
      isActive: dto.isActive ?? true,
      allowsPickup: dto.allowsPickup ?? false,
    });
    await this.validateResultingBranch(branch);
    const exists = await this.branchRepository.findOne({ where: { code } });
    if (exists)
      throw new ConflictException({
        code: 'BRANCH_CODE_DUPLICATE',
        message: 'El código de sucursal ya existe',
      });

    try {
      return await this.branchRepository.manager.transaction(async (tx) => {
        const saved = await tx.save(Branch, branch);
        await tx.save(
          BranchAudit,
          tx.create(BranchAudit, {
            branchId: saved.id,
            actorId,
            action: 'CREATE',
            previousState: null,
            newState: this.snapshot(saved),
          }),
        );
        return saved;
      });
    } catch (error) {
      return this.rethrowBranchConflict(error);
    }
  }

  async updateAdmin(
    id: string,
    dto: UpdateBranchDto,
    actorId: string,
  ): Promise<Branch> {
    // PartialType admite valores null bajo IsOptional, pero los atributos
    // obligatorios/no nulos de la entidad no pueden borrarse por PATCH.
    if (
      dto.code === null ||
      dto.name === null ||
      dto.isActive === null ||
      dto.allowsPickup === null
    ) {
      throw new BadRequestException({
        code: 'INVALID_BRANCH_FIELD',
        message: 'Código, nombre y flags de sucursal no admiten null',
      });
    }
    try {
      return await this.branchRepository.manager.transaction(async (tx) => {
        const branch = await tx.findOne(Branch, {
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!branch)
          throw new NotFoundException({
            code: 'BRANCH_NOT_FOUND',
            message: 'Sucursal no encontrada',
          });

        const previousState = this.snapshot(branch);
        if (dto.code !== undefined) branch.code = dto.code.trim().toUpperCase();
        if (dto.name !== undefined) branch.name = dto.name.trim();
        if (dto.address !== undefined)
          branch.address = dto.address?.trim() || null;
        if (dto.phone !== undefined) branch.phone = dto.phone?.trim() || null;
        if (dto.departmentId !== undefined)
          branch.departmentId = dto.departmentId;
        if (dto.districtId !== undefined) branch.districtId = dto.districtId;
        if (dto.isActive !== undefined) branch.isActive = dto.isActive;
        if (dto.allowsPickup !== undefined)
          branch.allowsPickup = dto.allowsPickup;
        await this.validateResultingBranch(branch);

        const newState = this.snapshot(branch);
        if (JSON.stringify(previousState) === JSON.stringify(newState))
          return branch;
        const saved = await tx.save(Branch, branch);
        await tx.save(
          BranchAudit,
          tx.create(BranchAudit, {
            branchId: saved.id,
            actorId,
            action: 'UPDATE',
            previousState,
            newState,
          }),
        );
        return saved;
      });
    } catch (error) {
      return this.rethrowBranchConflict(error);
    }
  }

  async findOne(id: string): Promise<Branch> {
    const branch = await this.branchRepository.findOne({
      where: { id },
      relations: ['department', 'district'],
    });
    if (!branch) {
      throw new NotFoundException(`Sucursal con ID ${id} no encontrada`);
    }
    return branch;
  }

  async validateDepartmentDistrict(
    departmentId: number,
    districtId: number,
  ): Promise<{ department: Department; district: District }> {
    const department = await this.departmentRepository.findOne({
      where: { id: departmentId, isActive: true },
    });

    if (!department) {
      throw new BadRequestException({
        code: 'INVALID_LOCATION',
        message: `El departamento con ID ${departmentId} no existe o no está activo`,
      });
    }

    const district = await this.districtRepository.findOne({
      where: { id: districtId, isActive: true },
    });

    if (!district) {
      throw new BadRequestException({
        code: 'INVALID_LOCATION',
        message: `El distrito con ID ${districtId} no existe o no está activo`,
      });
    }

    if (Number(district.departmentId) !== Number(departmentId)) {
      throw new BadRequestException({
        code: 'INVALID_LOCATION',
        message: `El distrito con ID ${districtId} no pertenece al departamento con ID ${departmentId}`,
      });
    }

    return { department, district };
  }

  async findAllPublic(
    queryDto?: BranchQueryDto,
  ): Promise<PublicBranchResponseDto[]> {
    const query = this.branchRepository
      .createQueryBuilder('b')
      .leftJoinAndSelect('b.department', 'department')
      .leftJoinAndSelect('b.district', 'district')
      .where('b.is_active = :isActive', { isActive: true })
      .andWhere('b.deleted_at IS NULL');

    if (queryDto?.allowsPickup === true) {
      query.andWhere('b.allows_pickup = :allowsPickup', { allowsPickup: true });
    }

    query.orderBy('b.name', 'ASC');

    const branches = await query.getMany();
    return branches.map((b) => PublicBranchResponseDto.fromEntity(b));
  }
}
