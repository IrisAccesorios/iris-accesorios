import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CategoriesService } from './categories.service';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../common/decorators/permissions.decorator';

@ApiTags('Categories')
@ApiBearerAuth()
@Controller('categories')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Get()
  @Permissions('categories:read')
  @ApiOperation({ summary: 'Listar categorías para administración' })
  @ApiOkResponse({
    description: 'Listado de categorías obtenido correctamente.',
  })
  async findAll() {
    return this.categoriesService.findAll();
  }

  @Post()
  @Permissions('categories:create')
  @ApiOperation({ summary: 'Crear una categoría' })
  @ApiCreatedResponse({ description: 'Categoría creada correctamente.' })
  @ApiConflictResponse({
    description: 'Ya existe una categoría con el mismo nombre.',
  })
  async create(@Body() dto: CreateCategoryDto) {
    return this.categoriesService.create(dto);
  }

  @Patch(':id')
  @Permissions('categories:update')
  @ApiOperation({ summary: 'Actualizar una categoría' })
  @ApiOkResponse({ description: 'Categoría actualizada correctamente.' })
  @ApiNotFoundResponse({ description: 'Categoría inexistente.' })
  @ApiConflictResponse({
    description: 'Ya existe otra categoría con el mismo nombre.',
  })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.categoriesService.update(id, dto);
  }

  @Delete(':id')
  @Permissions('categories:delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Eliminar una categoría' })
  @ApiNoContentResponse({ description: 'Categoría eliminada correctamente.' })
  @ApiNotFoundResponse({ description: 'Categoría inexistente.' })
  @ApiConflictResponse({
    description:
      'La categoría no puede eliminarse porque tiene inventarios asociados.',
  })
  async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.categoriesService.remove(id);
  }
}
