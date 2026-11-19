import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Not, Repository } from 'typeorm';
import { Category } from './entities/category.entity';
import { PublicCategoryResponseDto } from './dto/public-category-response.dto';
import { CategoryQueryDto } from './dto/category-query.dto';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { ProductStatus } from '../products/enums/product-status.enum';
import { InventoryStatus } from '../inventory/enums/inventory-status.enum';
import { Inventory } from '../inventory/entities/inventory.entity';

@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(Category)
    private readonly categoryRepository: Repository<Category>,
    private readonly dataSource: DataSource,
  ) {}

  private normalizeName(name: string): string {
    return name.trim().replace(/\s+/g, ' ');
  }

  private normalizeNameForComparison(name: string): string {
    return this.normalizeName(name).toLocaleLowerCase('es');
  }

  private async ensureNameIsUnique(
    name: string,
    excludeId?: number,
  ): Promise<void> {
    const normalized = this.normalizeNameForComparison(name);

    const query = this.categoryRepository
      .createQueryBuilder('category')
      .where(
        `LOWER(REGEXP_REPLACE(TRIM(category.nombre), '\\s+', ' ', 'g')) = :normalized`,
        { normalized },
      );

    if (excludeId !== undefined) {
      query.andWhere('category.id != :excludeId', { excludeId });
    }

    const existing = await query.getOne();

    if (existing) {
      throw new ConflictException(
        'Ya existe una categoría con el mismo nombre',
      );
    }
  }

  async findAll(): Promise<Category[]> {
    return this.categoryRepository.find({
      order: { nombre: 'ASC' },
    });
  }

  async findOne(id: number): Promise<Category> {
    const category = await this.categoryRepository.findOne({ where: { id } });

    if (!category) {
      throw new NotFoundException(`Categoría con ID ${id} no encontrada`);
    }

    return category;
  }

  async create(dto: CreateCategoryDto): Promise<Category> {
    const nombre = this.normalizeName(dto.nombre);

    await this.ensureNameIsUnique(nombre);

    const category = this.categoryRepository.create({
      nombre,
      descripcion:
          dto.descripcion != null
          ? dto.descripcion.trim() || null
          : null,
    });

    try {
      return await this.categoryRepository.save(category);
    } catch (error: any) {
      if (error?.code === '23505') {
        throw new ConflictException(
          'Ya existe una categoría con el mismo nombre',
        );
      }
      throw error;
    }
  }

  async update(id: number, dto: UpdateCategoryDto): Promise<Category> {
    const category = await this.findOne(id);

    if (dto.nombre !== undefined) {
      const nombre = this.normalizeName(dto.nombre);
      await this.ensureNameIsUnique(nombre, id);
      category.nombre = nombre;
    }

    if (dto.descripcion !== undefined) {
      category.descripcion = dto.descripcion?.trim() || null;
    }

    try {
      return await this.categoryRepository.save(category);
    } catch (error: any) {
      if (error?.code === '23505') {
        throw new ConflictException(
          'Ya existe una categoría con el mismo nombre',
        );
      }
      throw error;
    }
  }

  async remove(id: number): Promise<void> {
    const category = await this.findOne(id);

    const inventoriesCount = await this.dataSource
      .getRepository(Inventory)
      .count({
        where: { categoryId: id },
      });

    if (inventoriesCount > 0) {
      throw new ConflictException(
        'La categoría no puede eliminarse porque tiene inventarios o productos asociados',
      );
    }

    await this.categoryRepository.remove(category);
  }

  async findAllPublic(
    queryDto?: CategoryQueryDto,
  ): Promise<PublicCategoryResponseDto[]> {
    const query = this.categoryRepository
      .createQueryBuilder('c')
      .leftJoin('inventories', 'inv', 'inv.category_id = c.id')
      .leftJoin(
        'products',
        'p',
        'p.inventory_id = inv.id AND p.deleted_at IS NULL AND p.status = :activeStatus AND p.is_published = :isPublished AND inv.status != :outOfStock',
        {
          activeStatus: ProductStatus.ACTIVE,
          isPublished: true,
          outOfStock: InventoryStatus.OUT_OF_STOCK,
        },
      )
      .select('c.id', 'id')
      .addSelect('c.nombre', 'nombre')
      .addSelect('c.descripcion', 'descripcion')
      .addSelect('COUNT(DISTINCT p.id)', 'publishedProductsCount')
      .groupBy('c.id')
      .addGroupBy('c.nombre')
      .addGroupBy('c.descripcion')
      .orderBy('c.nombre', 'ASC');

    if (queryDto?.publishedOnly === true) {
      query.having('COUNT(DISTINCT p.id) > 0');
    }

    const rawResults = await query.getRawMany();

    return rawResults.map((raw) => {
      const dto = new PublicCategoryResponseDto();
      dto.id = Number(raw.id);
      dto.name = raw.nombre;
      dto.slug = PublicCategoryResponseDto.generateSlug(raw.nombre);
      dto.publishedProductsCount = Number(raw.publishedProductsCount ?? 0);
      dto.description = raw.descripcion ?? null;
      return dto;
    });
  }

  async findOnePublic(id: number): Promise<PublicCategoryResponseDto> {
    const query = this.categoryRepository
      .createQueryBuilder('c')
      .leftJoin('inventories', 'inv', 'inv.category_id = c.id')
      .leftJoin(
        'products',
        'p',
        'p.inventory_id = inv.id AND p.deleted_at IS NULL AND p.status = :activeStatus AND p.is_published = :isPublished AND inv.status != :outOfStock',
        {
          activeStatus: ProductStatus.ACTIVE,
          isPublished: true,
          outOfStock: InventoryStatus.OUT_OF_STOCK,
        },
      )
      .select('c.id', 'id')
      .addSelect('c.nombre', 'nombre')
      .addSelect('c.descripcion', 'descripcion')
      .addSelect('COUNT(DISTINCT p.id)', 'publishedProductsCount')
      .where('c.id = :id', { id })
      .groupBy('c.id')
      .addGroupBy('c.nombre')
      .addGroupBy('c.descripcion');

    const raw = await query.getRawOne();

    if (!raw) {
      throw new NotFoundException(`Categoría con ID ${id} no encontrada`);
    }

    const dto = new PublicCategoryResponseDto();
    dto.id = Number(raw.id);
    dto.name = raw.nombre;
    dto.slug = PublicCategoryResponseDto.generateSlug(raw.nombre);
    dto.publishedProductsCount = Number(raw.publishedProductsCount ?? 0);
    dto.description = raw.descripcion ?? null;
    return dto;
  }
}
