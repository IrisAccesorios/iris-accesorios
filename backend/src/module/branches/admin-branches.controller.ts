import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { BranchesService } from './branches.service';
import { AdminBranchQueryDto } from './dto/admin-branch-query.dto';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';

@ApiTags('ERP - Sucursales')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('admin/branches')
export class AdminBranchesController {
  constructor(private readonly branchesService: BranchesService) {}

  @Get()
  @Permissions('branches:read')
  @ApiOperation({
    summary: 'Listar todas las sucursales, incluidas las inactivas',
  })
  findAll(@Query() query: AdminBranchQueryDto) {
    return this.branchesService.findAllAdmin(query);
  }

  @Get(':id')
  @Permissions('branches:read')
  @ApiOperation({ summary: 'Consultar una sucursal para edición' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.branchesService.findOne(id);
  }

  @Post()
  @Permissions('branches:create')
  @ApiOperation({
    summary: 'Crear sucursal con validaciones geográficas y auditoría',
  })
  create(@Body() dto: CreateBranchDto, @Req() req: any) {
    return this.branchesService.createAdmin(
      dto,
      req.user.userId || req.user.id,
    );
  }

  @Patch(':id')
  @Permissions('branches:update')
  @ApiOperation({
    summary: 'Modificar atributos, dirección y disponibilidad de retiro',
  })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBranchDto,
    @Req() req: any,
  ) {
    return this.branchesService.updateAdmin(
      id,
      dto,
      req.user.userId || req.user.id,
    );
  }
}
