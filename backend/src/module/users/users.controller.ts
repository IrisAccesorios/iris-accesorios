import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  UseGuards,
  Request,
  Query,
  Param,
  Body,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
  Header,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { UsersService } from './users.service';
import { FindUsersQueryDto } from './dto/find-users-query.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { AssignRolesDto } from './dto/assign-roles.dto';
import { ReplaceUserModulePermissionsDto } from './dto/replace-user-module-permissions.dto';
import { plainToInstance } from 'class-transformer';
import { UserResponseDto } from './dto/user-response.dto';
import { CreateUserResponseDto } from './dto/create-user-response.dto';
import {
  UserTemporaryPasswordResponseDto,
  UserUnlockResponseDto,
} from './dto/user-temporary-password-response.dto';
import {
  ApiTags,
  ApiBearerAuth,
  ApiQuery,
  ApiParam,
  ApiBody,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiBadRequestResponse,
  ApiNoContentResponse,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiConflictResponse,
  ApiOperation,
} from '@nestjs/swagger';

const USER_RESPONSE_ITEM_SCHEMA: Record<string, any> = {
  type: 'object',
  properties: {
    id: { type: 'string', example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec9' },
    username: { type: 'string', example: 'ana.gutierrez' },
    firstName: { type: 'string', example: 'Ana' },
    lastName: { type: 'string', example: 'Gutiérrez' },
    email: { type: 'string', example: 'ana.gutierrez@empresa.local' },
    phone: { type: 'string', example: '+503 7123-4567', nullable: true },
    isActive: { type: 'boolean', example: true },
    isBlocked: { type: 'boolean', example: false },
    mustChangePassword: { type: 'boolean', example: true },
    failedLoginAttempts: { type: 'integer', example: 0 },
    lockedUntil: {
      type: 'string',
      format: 'date-time',
      example: null,
      nullable: true,
    },
    createdAt: {
      type: 'string',
      format: 'date-time',
      example: '2026-07-22T00:20:17.000Z',
    },
    updatedAt: {
      type: 'string',
      format: 'date-time',
      example: '2026-07-22T00:20:17.000Z',
    },
    roles: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            example: 'a2b16384-c113-49cd-b5d6-8c4d5865dec1',
          },
          name: { type: 'string', example: 'EMPLEADO' },
          description: {
            type: 'string',
            example: 'Empleado ERP',
            nullable: true,
          },
        },
      },
    },
    modulePermissions: {
      type: 'array',
      items: { type: 'string' },
      example: ['dashboard', 'pos'],
    },
    permissions: {
      type: 'array',
      items: { type: 'string' },
      example: ['dashboard:read', 'pos:read'],
    },
  },
};

function buildStandardSuccessSchema(
  innerProperties: Record<string, any>,
): Record<string, any> {
  return {
    type: 'object',
    properties: {
      success: { type: 'boolean', example: true },
      data: {
        type: 'object',
        properties: innerProperties,
      },
    },
  };
}

function buildStandardErrorSchema(
  code: string,
  message: string,
  includeDetails = false,
): Record<string, any> {
  return {
    type: 'object',
    properties: {
      success: { type: 'boolean', example: false },
      error: {
        type: 'object',
        properties: {
          code: { type: 'string', example: code },
          message: { type: 'string', example: message },
          ...(includeDetails
            ? {
                details: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      field: { type: 'string', example: 'username' },
                      message: { type: 'string', example: message },
                    },
                  },
                },
              }
            : {}),
        },
      },
      timestamp: {
        type: 'string',
        format: 'date-time',
        example: '2026-08-26T12:00:00.000Z',
      },
    },
  };
}

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERADMIN')
  @ApiOperation({
    summary: 'Crear un nuevo usuario administrativo con contraseña temporal',
    description:
      'Crea un nuevo usuario en el sistema con roles y permisos de módulo, devolviendo la contraseña temporal generada en servidor únicamente en esta respuesta HTTP 201 con Cache-Control: no-store.',
  })
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Header('Cache-Control', 'no-store')
  @ApiCreatedResponse({
    description:
      'El usuario ha sido creado exitosamente y se entrega la contraseña temporal una única vez en body.data.temporaryPassword.',
    schema: buildStandardSuccessSchema({
      status: { type: 'string', example: 'success' },
      message: { type: 'string', example: 'Usuario creado exitosamente' },
      data: USER_RESPONSE_ITEM_SCHEMA,
      temporaryPassword: {
        type: 'string',
        example: '<TEMPORARY_PASSWORD_GENERATED_ONCE>',
        description:
          'Contraseña temporal generada en servidor y entregada únicamente en esta respuesta HTTP 201.',
      },
    }),
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado: Token de acceso no válido o no enviado.',
    schema: buildStandardErrorSchema('UNAUTHORIZED', 'Unauthorized'),
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: Se requiere rol ADMIN o SUPERADMIN y respetar la jerarquía de roles.',
    schema: buildStandardErrorSchema(
      'FORBIDDEN',
      'Operación denegada: No posees privilegios para asignar roles superiores a los propios.',
    ),
  })
  @ApiNotFoundResponse({
    description: 'No encontrado: Uno o más roles especificados no existen.',
    schema: buildStandardErrorSchema(
      'NOT_FOUND',
      'Uno o más roles especificados no fueron encontrados',
    ),
  })
  @ApiConflictResponse({
    description:
      'Conflicto: El correo electrónico o nombre de usuario ya está registrado (EMAIL_ALREADY_EXISTS / USERNAME_ALREADY_EXISTS).',
    schema: buildStandardErrorSchema(
      'USERNAME_ALREADY_EXISTS',
      'El nombre de usuario ya está registrado',
    ),
  })
  @ApiBadRequestResponse({
    description:
      'Solicitud incorrecta: Datos de entrada inválidos según ValidationPipe (VALIDATION_ERROR).',
    schema: buildStandardErrorSchema(
      'VALIDATION_ERROR',
      'Los datos enviados no son válidos',
      true,
    ),
  })
  @ApiBody({
    type: CreateUserDto,
    description: 'Datos del nuevo usuario a crear',
  })
  async create(
    @Request() req: any,
    @Body() createUserDto: CreateUserDto,
  ): Promise<CreateUserResponseDto> {
    const { user, temporaryPassword } = await this.usersService.create(
      createUserDto,
      req.user,
    );
    const serializedUser = plainToInstance(UserResponseDto, user, {
      excludeExtraneousValues: true,
    });
    return {
      status: 'success',
      message: 'Usuario creado exitosamente',
      data: serializedUser,
      temporaryPassword,
    };
  }

  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Obtener perfil del usuario autenticado',
    description:
      'Retorna los detalles del usuario actual extraídos a partir del token de acceso JWT provisto en la cabecera.',
  })
  @Get('profile')
  @ApiUnauthorizedResponse({
    description: 'No autorizado: Token de acceso no válido o no enviado.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 401 },
        message: { type: 'string', example: 'Unauthorized' },
      },
    },
  })
  getProfile(@Request() req) {
    return {
      message: '¡Acceso exitoso a la ruta protegida!',
      user: req.user,
    };
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('users:read')
  @ApiOperation({
    summary: 'Listar usuarios con filtros y paginación',
    description:
      'Retorna un listado paginado y filtrado de usuarios en el sistema, permitiendo búsquedas por nombre, email, rol y estado activo.',
  })
  @Get()
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    description: 'Número de página (paginación basada en offset)',
    example: 1,
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: 'Cantidad de elementos por página (máximo 100)',
    example: 10,
  })
  @ApiQuery({
    name: 'search',
    required: false,
    type: String,
    description:
      'Término de búsqueda parcial sobre nombre, apellido, nombre completo, username o email (case-insensitive)',
  })
  @ApiQuery({
    name: 'email',
    required: false,
    type: String,
    description: 'Búsqueda parcial sobre email (escapa comodines % y _)',
  })
  @ApiQuery({
    name: 'isActive',
    required: false,
    type: Boolean,
    description: 'Filtrar por estado activo o inactivo',
  })
  @ApiQuery({
    name: 'roleId',
    required: false,
    type: String,
    description: 'Filtrar por ID de rol asociado (UUID)',
  })
  @ApiOkResponse({
    description: 'Listado de usuarios obtenido exitosamente.',
    schema: buildStandardSuccessSchema({
      status: { type: 'string', example: 'success' },
      message: { type: 'string', example: 'Usuarios obtenidos exitosamente' },
      data: { type: 'array', items: USER_RESPONSE_ITEM_SCHEMA },
      meta: {
        type: 'object',
        properties: {
          total: { type: 'integer', example: 1 },
          page: { type: 'integer', example: 1 },
          limit: { type: 'integer', example: 10 },
          totalPages: { type: 'integer', example: 1 },
        },
      },
    }),
  })
  @ApiBadRequestResponse({
    description:
      'Parámetros de consulta inválidos (ej. limit > 100 o roleId inválido).',
    schema: buildStandardErrorSchema(
      'VALIDATION_ERROR',
      'Los datos enviados no son válidos',
      true,
    ),
  })
  @ApiUnauthorizedResponse({
    description:
      'No autorizado: Token de acceso no válido o no enviado en el encabezado Authorization.',
    schema: buildStandardErrorSchema('UNAUTHORIZED', 'Unauthorized'),
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: El usuario no cuenta con el permiso users:read requerido.',
    schema: buildStandardErrorSchema(
      'FORBIDDEN',
      'Acceso denegado: No tienes permisos suficientes para realizar esta acción',
    ),
  })
  async findAll(@Query() query: FindUsersQueryDto) {
    const { page, limit, ...filters } = query;
    const { users, meta } = await this.usersService.findAll(
      page,
      limit,
      filters,
    );
    const serializedUsers = plainToInstance(UserResponseDto, users, {
      excludeExtraneousValues: true,
    });
    return {
      status: 'success',
      message: 'Usuarios obtenidos exitosamente',
      data: serializedUsers,
      meta,
    };
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('users:read')
  @ApiOperation({
    summary: 'Obtener catálogo canónico de módulos seleccionables',
    description:
      'Retorna la lista canónica de los 11 módulos disponibles en el sistema con sus códigos, etiquetas y descripciones.',
  })
  @ApiOkResponse({
    description: 'Catálogo de permisos de módulo obtenido exitosamente.',
    schema: buildStandardSuccessSchema({
      status: { type: 'string', example: 'success' },
      message: {
        type: 'string',
        example: 'Catálogo de permisos de módulo obtenido exitosamente',
      },
      data: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            code: { type: 'string', example: 'dashboard' },
            label: { type: 'string', example: 'Dashboard' },
            description: {
              type: 'string',
              example:
                'Acceso exclusivo de lectura al panel de métricas y KPIs',
            },
          },
        },
      },
    }),
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado - Token JWT ausente o inválido.',
    schema: buildStandardErrorSchema('UNAUTHORIZED', 'Unauthorized'),
  })
  @ApiForbiddenResponse({
    description: 'Permisos insuficientes para consultar el catálogo.',
    schema: buildStandardErrorSchema(
      'FORBIDDEN',
      'Acceso denegado: No tienes permisos suficientes para realizar esta acción',
    ),
  })
  @Get('module-permissions/catalog')
  getModulePermissionsCatalog() {
    const data = this.usersService.getModulePermissionsCatalog();
    return {
      status: 'success',
      message: 'Catálogo de permisos de módulo obtenido exitosamente',
      data,
    };
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('users:read')
  @ApiOperation({
    summary: 'Obtener detalle de usuario por ID',
    description:
      'Retorna los detalles completos de un usuario a partir de su ID (UUID), incluyendo sus roles y la lista de permisos efectivos unificados.',
  })
  @Get(':id')
  @ApiParam({
    name: 'id',
    type: String,
    description: 'Identificador único del usuario (UUID versión 4)',
    example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec9',
  })
  @ApiOkResponse({
    description: 'Detalle del usuario obtenido exitosamente.',
    schema: buildStandardSuccessSchema({
      status: { type: 'string', example: 'success' },
      message: { type: 'string', example: 'Usuario obtenido exitosamente' },
      data: USER_RESPONSE_ITEM_SCHEMA,
    }),
  })
  @ApiBadRequestResponse({
    description: 'ID de usuario (UUID v4) inválido.',
    schema: buildStandardErrorSchema(
      'BAD_REQUEST',
      'Validation failed (uuid is expected)',
    ),
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado: Token de acceso no válido o no enviado.',
    schema: buildStandardErrorSchema('UNAUTHORIZED', 'Unauthorized'),
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: El usuario no cuenta con el permiso users:read requerido.',
    schema: buildStandardErrorSchema(
      'FORBIDDEN',
      'Acceso denegado: No tienes permisos suficientes para realizar esta acción',
    ),
  })
  @ApiNotFoundResponse({
    description:
      'No encontrado: El usuario especificado no existe o ha sido eliminado lógicamente (soft deleted).',
    schema: buildStandardErrorSchema('NOT_FOUND', 'Usuario no encontrado'),
  })
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    const result = await this.usersService.findOne(id);
    const serializedUser = plainToInstance(UserResponseDto, result, {
      excludeExtraneousValues: true,
    });
    return {
      status: 'success',
      message: 'Usuario obtenido exitosamente',
      data: serializedUser,
    };
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('users:read')
  @ApiOperation({
    summary: 'Consultar permisos de módulo de un integrante',
    description:
      'Devuelve el estado de los 11 módulos canónicos (indicando si están habilitados para el usuario), sus roles visuales y si es un usuario privilegiado (ADMIN/SUPERADMIN).',
  })
  @ApiParam({
    name: 'id',
    type: String,
    description: 'Identificador único del usuario (UUID versión 4)',
    example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec9',
  })
  @ApiOkResponse({
    description: 'Permisos de módulo del usuario obtenidos exitosamente.',
    schema: buildStandardSuccessSchema({
      status: { type: 'string', example: 'success' },
      message: {
        type: 'string',
        example: 'Permisos de módulo del usuario obtenidos exitosamente',
      },
      data: {
        type: 'object',
        properties: {
          userId: {
            type: 'string',
            example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec9',
          },
          visualRoles: {
            type: 'array',
            items: { type: 'string' },
            example: ['EMPLEADO'],
          },
          isPrivileged: { type: 'boolean', example: false },
          assignedModules: {
            type: 'array',
            items: { type: 'string' },
            example: ['dashboard', 'orders'],
          },
          modules: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                moduleCode: { type: 'string', example: 'dashboard' },
                label: { type: 'string', example: 'Dashboard' },
                description: {
                  type: 'string',
                  example:
                    'Acceso exclusivo de lectura al panel de métricas y KPIs',
                },
                enabled: { type: 'boolean', example: true },
              },
            },
          },
        },
      },
    }),
  })
  @ApiBadRequestResponse({
    description: 'ID de usuario (UUID v4) inválido.',
    schema: buildStandardErrorSchema(
      'BAD_REQUEST',
      'Validation failed (uuid is expected)',
    ),
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado - Token JWT ausente o inválido.',
    schema: buildStandardErrorSchema('UNAUTHORIZED', 'Unauthorized'),
  })
  @ApiForbiddenResponse({
    description: 'Permisos insuficientes para consultar permisos de usuario.',
    schema: buildStandardErrorSchema(
      'FORBIDDEN',
      'Acceso denegado: No tienes permisos suficientes para realizar esta acción',
    ),
  })
  @ApiNotFoundResponse({
    description: 'Usuario no encontrado o dado de baja.',
    schema: buildStandardErrorSchema('NOT_FOUND', 'Usuario no encontrado'),
  })
  @Get(':id/module-permissions')
  async getUserModulePermissions(@Param('id', ParseUUIDPipe) id: string) {
    const data = await this.usersService.getUserModulePermissions(id);
    return {
      status: 'success',
      message: 'Permisos de módulo del usuario obtenidos exitosamente',
      data,
    };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERADMIN')
  @ApiOperation({
    summary: 'Reemplazar atómicamente los permisos de módulo de un integrante',
    description:
      'Reemplaza idempotente y atómicamente los permisos de módulo de un integrante no privilegiado. Requiere rol ADMIN o SUPERADMIN. Incrementa tokenVersion para invalidar sesiones activas en caso de cambios efectivos.',
  })
  @ApiParam({
    name: 'id',
    type: String,
    description:
      'Identificador único del usuario a configurar (UUID versión 4)',
    example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec9',
  })
  @ApiBody({ type: ReplaceUserModulePermissionsDto })
  @ApiOkResponse({
    description: 'Permisos de módulo reemplazados exitosamente.',
    schema: buildStandardSuccessSchema({
      status: { type: 'string', example: 'success' },
      message: {
        type: 'string',
        example: 'Permisos de módulo reemplazados exitosamente',
      },
      data: {
        type: 'object',
        properties: {
          userId: {
            type: 'string',
            example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec9',
          },
          visualRoles: {
            type: 'array',
            items: { type: 'string' },
            example: ['EMPLEADO'],
          },
          isPrivileged: { type: 'boolean', example: false },
          assignedModules: {
            type: 'array',
            items: { type: 'string' },
            example: ['dashboard', 'orders'],
          },
          modules: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                moduleCode: { type: 'string', example: 'dashboard' },
                label: { type: 'string', example: 'Dashboard' },
                description: {
                  type: 'string',
                  example:
                    'Acceso exclusivo de lectura al panel de métricas y KPIs',
                },
                enabled: { type: 'boolean', example: true },
              },
            },
          },
          diff: {
            type: 'object',
            properties: {
              added: {
                type: 'array',
                items: { type: 'string' },
                example: ['orders'],
              },
              removed: {
                type: 'array',
                items: { type: 'string' },
                example: [],
              },
              unchanged: { type: 'boolean', example: false },
            },
          },
        },
      },
    }),
  })
  @ApiBadRequestResponse({
    description:
      'Payload inválido o código de módulo desconocido (VALIDATION_ERROR).',
    schema: buildStandardErrorSchema(
      'VALIDATION_ERROR',
      'Los datos enviados no son válidos',
      true,
    ),
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado - Token JWT ausente o inválido.',
    schema: buildStandardErrorSchema('UNAUTHORIZED', 'Unauthorized'),
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: Se requiere rol ADMIN/SUPERADMIN o se intentó modificar una cuenta privilegiada.',
    schema: buildStandardErrorSchema(
      'FORBIDDEN',
      'No se pueden modificar permisos de módulo para cuentas con roles privilegiados (ADMIN o SUPERADMIN)',
    ),
  })
  @ApiNotFoundResponse({
    description: 'Usuario no encontrado o dado de baja.',
    schema: buildStandardErrorSchema('NOT_FOUND', 'Usuario no encontrado'),
  })
  @Put(':id/module-permissions')
  async replaceUserModulePermissions(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplaceUserModulePermissionsDto,
    @Request() req: any,
  ) {
    const data = await this.usersService.replaceUserModulePermissions(
      id,
      dto,
      req.user,
    );
    return {
      status: 'success',
      message: 'Permisos de módulo reemplazados exitosamente',
      data,
    };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERADMIN')
  @ApiOperation({
    summary: 'Actualizar información de un usuario',
    description:
      'Modifica los datos personales, roles, teléfono y/o permisos de módulo de un usuario existente, previniendo desactivar al último SUPERADMIN activo en tiempo real.',
  })
  @Patch(':id')
  @ApiParam({
    name: 'id',
    type: String,
    description:
      'Identificador único del usuario a actualizar (UUID versión 4)',
    example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec9',
  })
  @ApiOkResponse({
    description: 'El usuario ha sido actualizado exitosamente.',
    schema: buildStandardSuccessSchema({
      status: { type: 'string', example: 'success' },
      message: { type: 'string', example: 'Usuario actualizado exitosamente' },
      data: USER_RESPONSE_ITEM_SCHEMA,
    }),
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado: Token de acceso no válido o no enviado.',
    schema: buildStandardErrorSchema('UNAUTHORIZED', 'Unauthorized'),
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: Se requiere rol ADMIN/SUPERADMIN o se intentó mutar cuenta SUPERADMIN / asignar rol superior / asignar módulos a cuenta privilegiada.',
    schema: buildStandardErrorSchema(
      'FORBIDDEN',
      'Operación denegada: No posees privilegios para modificar una cuenta SUPERADMIN.',
    ),
  })
  @ApiNotFoundResponse({
    description:
      'No encontrado: El usuario a editar o alguno de los roles especificados no existen.',
    schema: buildStandardErrorSchema('NOT_FOUND', 'Usuario no encontrado'),
  })
  @ApiConflictResponse({
    description:
      'Conflicto: Username/correo duplicado o violación a la protección del último SUPERADMIN activo.',
    schema: buildStandardErrorSchema(
      'USERNAME_ALREADY_EXISTS',
      'El nombre de usuario ya está registrado',
    ),
  })
  @ApiBadRequestResponse({
    description:
      'Solicitud incorrecta: Datos malformados o parámetros de entrada no válidos (VALIDATION_ERROR).',
    schema: buildStandardErrorSchema(
      'VALIDATION_ERROR',
      'Los datos enviados no son válidos',
      true,
    ),
  })
  @ApiBody({
    type: UpdateUserDto,
    description: 'Campos del usuario a actualizar (todos opcionales)',
  })
  async update(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateUserDto: UpdateUserDto,
  ) {
    const result = await this.usersService.update(id, updateUserDto, req.user);
    const serializedUser = plainToInstance(UserResponseDto, result, {
      excludeExtraneousValues: true,
    });
    return {
      status: 'success',
      message: 'Usuario actualizado exitosamente',
      data: serializedUser,
    };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERADMIN')
  @ApiOperation({
    summary: 'Reasignar roles a un usuario',
    description:
      'Reemplaza de forma transaccional el conjunto de roles asociados a un usuario y recalifica de forma inmediata sus permisos efectivos en el sistema.',
  })
  @Patch(':id/roles')
  @ApiParam({
    name: 'id',
    type: String,
    description:
      'Identificador único del usuario a reasignar roles (UUID versión 4)',
    example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec9',
  })
  @ApiOkResponse({
    description:
      'Los roles han sido reasignados exitosamente de forma transaccional y los permisos recalificados.',
    schema: buildStandardSuccessSchema({
      status: { type: 'string', example: 'success' },
      message: { type: 'string', example: 'Roles asignados exitosamente' },
      data: USER_RESPONSE_ITEM_SCHEMA,
    }),
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado: Token de acceso no válido o no enviado.',
    schema: buildStandardErrorSchema('UNAUTHORIZED', 'Unauthorized'),
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: Se requiere rol ADMIN/SUPERADMIN y respetar la jerarquía de roles.',
    schema: buildStandardErrorSchema(
      'FORBIDDEN',
      'Operación denegada: No posees privilegios para asignar roles superiores a los propios.',
    ),
  })
  @ApiNotFoundResponse({
    description:
      'No encontrado: El usuario o alguno de los roles provistos en la lista no existen.',
    schema: buildStandardErrorSchema('NOT_FOUND', 'Usuario no encontrado'),
  })
  @ApiConflictResponse({
    description:
      'Conflicto: La operación violaría la regla del último SUPERADMIN activo.',
    schema: buildStandardErrorSchema(
      'CONFLICT',
      'Operación rechazada: No se puede remover el rol SUPERADMIN del último administrador activo en el sistema.',
    ),
  })
  @ApiBadRequestResponse({
    description: 'Formato de datos de entrada inválidos (VALIDATION_ERROR).',
    schema: buildStandardErrorSchema(
      'VALIDATION_ERROR',
      'Los datos enviados no son válidos',
      true,
    ),
  })
  @ApiBody({
    type: AssignRolesDto,
    description:
      'Lista de IDs de roles a asignar al usuario (reemplaza los actuales)',
  })
  async assignRoles(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() assignRolesDto: AssignRolesDto,
  ) {
    const result = await this.usersService.assignRoles(
      id,
      assignRolesDto,
      req.user,
    );
    const serializedUser = plainToInstance(UserResponseDto, result, {
      excludeExtraneousValues: true,
    });
    return {
      status: 'success',
      message: 'Roles asignados exitosamente',
      data: serializedUser,
    };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERADMIN')
  @ApiOperation({
    summary: 'Eliminar usuario de forma lógica (soft delete)',
    description:
      'Desactiva al usuario y aplica un borrado lógico en la base de datos de manera transaccional, revocando inmediatamente todos sus refresh tokens activos.',
  })
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiParam({
    name: 'id',
    type: String,
    description: 'Identificador único del usuario a eliminar (UUID versión 4)',
    example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec9',
  })
  @ApiNoContentResponse({
    description:
      'El usuario ha sido desactivado y eliminado lógicamente de forma transaccional con éxito (sin contenido).',
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado: Token de acceso no válido o no enviado.',
    schema: buildStandardErrorSchema('UNAUTHORIZED', 'Unauthorized'),
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: Se requiere rol ADMIN/SUPERADMIN y respetar la jerarquía sobre SUPERADMIN.',
    schema: buildStandardErrorSchema(
      'FORBIDDEN',
      'Operación denegada: No posees privilegios para modificar una cuenta SUPERADMIN.',
    ),
  })
  @ApiNotFoundResponse({
    description: 'No encontrado: El usuario especificado no existe.',
    schema: buildStandardErrorSchema('NOT_FOUND', 'Usuario no encontrado'),
  })
  @ApiConflictResponse({
    description:
      'Conflicto: No se puede eliminar o desactivar al último administrador SUPERADMIN activo del sistema.',
    schema: buildStandardErrorSchema(
      'CONFLICT',
      'Operación rechazada: No se puede eliminar o desactivar al último administrador activo en el sistema.',
    ),
  })
  async remove(@Request() req: any, @Param('id', ParseUUIDPipe) id: string) {
    await this.usersService.remove(id, req.user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERADMIN')
  @ApiOperation({
    summary: 'Regenerar contraseña temporal del usuario',
    description:
      'Rota de forma transaccional la contraseña temporal del usuario con bloqueo pesimista, invalida sesiones y tokens previos y devuelve la nueva contraseña una sola vez en body.data.temporaryPassword con Cache-Control: no-store sin modificar el estado de bloqueo ni activación.',
  })
  @Post(':id/generate-temporary-password')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiParam({
    name: 'id',
    type: String,
    description: 'Identificador único del usuario (UUID v4)',
    example: 'f8d3848b-d113-49cd-a5d6-8c4d5865dec9',
  })
  @ApiOkResponse({
    description:
      'Contraseña temporal regenerada exitosamente (ubicada en body.data.temporaryPassword).',
    schema: buildStandardSuccessSchema({
      status: { type: 'string', example: 'success' },
      message: {
        type: 'string',
        example: 'Contraseña temporal generada exitosamente',
      },
      data: USER_RESPONSE_ITEM_SCHEMA,
      temporaryPassword: {
        type: 'string',
        example: '<TEMPORARY_PASSWORD_GENERATED_ONCE>',
      },
    }),
  })
  @ApiBadRequestResponse({
    description: 'Solicitud incorrecta: ID de usuario (UUID v4) inválido.',
    schema: buildStandardErrorSchema(
      'BAD_REQUEST',
      'Validation failed (uuid is expected)',
    ),
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado: Token de acceso no válido o no enviado.',
    schema: buildStandardErrorSchema('UNAUTHORIZED', 'Unauthorized'),
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: Se requiere rol ADMIN o SUPERADMIN y respetar la jerarquía.',
    schema: buildStandardErrorSchema(
      'FORBIDDEN',
      'Operación denegada: No posees privilegios para modificar una cuenta SUPERADMIN.',
    ),
  })
  @ApiNotFoundResponse({
    description:
      'No encontrado: El usuario especificado no existe o fue eliminado.',
    schema: buildStandardErrorSchema('NOT_FOUND', 'Usuario no encontrado'),
  })
  async generateTemporaryPassword(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<UserTemporaryPasswordResponseDto> {
    const { user, temporaryPassword } =
      await this.usersService.generateTemporaryPassword(id, req.user);
    const serializedUser = plainToInstance(UserResponseDto, user, {
      excludeExtraneousValues: true,
    });
    return {
      status: 'success',
      message: 'Contraseña temporal generada exitosamente',
      data: serializedUser,
      temporaryPassword,
    };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERADMIN')
  @ApiOperation({
    summary: 'Desbloquear un usuario bloqueado',
    description:
      'Restablece exclusivamente el bloqueo e intentos fallidos de una cuenta activa sin rotar su contraseña ni reactivar cuentas inactivas.',
  })
  @ApiParam({
    name: 'id',
    type: String,
    description: 'Identificador único del usuario (UUID v4)',
    example: 'f8d3848b-d113-49cd-a5d6-8c4d5865dec9',
  })
  @ApiOkResponse({
    description: 'El usuario ha sido desbloqueado exitosamente.',
    schema: buildStandardSuccessSchema({
      status: { type: 'string', example: 'success' },
      message: { type: 'string', example: 'Usuario desbloqueado exitosamente' },
      data: USER_RESPONSE_ITEM_SCHEMA,
    }),
  })
  @ApiBadRequestResponse({
    description: 'Solicitud incorrecta: ID de usuario (UUID v4) inválido.',
    schema: buildStandardErrorSchema(
      'BAD_REQUEST',
      'Validation failed (uuid is expected)',
    ),
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado: Token de acceso no válido o no enviado.',
    schema: buildStandardErrorSchema('UNAUTHORIZED', 'Unauthorized'),
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: Se requiere rol ADMIN o SUPERADMIN y respetar la jerarquía.',
    schema: buildStandardErrorSchema(
      'FORBIDDEN',
      'Operación denegada: No posees privilegios para modificar una cuenta SUPERADMIN.',
    ),
  })
  @ApiNotFoundResponse({
    description:
      'No encontrado: El usuario especificado no existe o fue eliminado.',
    schema: buildStandardErrorSchema('NOT_FOUND', 'Usuario no encontrado'),
  })
  @ApiConflictResponse({
    description:
      'Conflicto: No se puede desbloquear una cuenta inactiva (USER_INACTIVE).',
    schema: buildStandardErrorSchema(
      'USER_INACTIVE',
      'Operación rechazada: No se puede desbloquear una cuenta inactiva.',
    ),
  })
  @Patch(':id/unlock')
  async unlockUser(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<UserUnlockResponseDto> {
    const result = await this.usersService.unlockUser(id, req.user);
    const serializedUser = plainToInstance(UserResponseDto, result, {
      excludeExtraneousValues: true,
    });
    return {
      status: 'success',
      message: 'Usuario desbloqueado exitosamente',
      data: serializedUser,
    };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERADMIN')
  @ApiOperation({
    summary: 'Desbloquear un usuario y rotar su contraseña temporal',
    description:
      'Desbloquea una cuenta activa y rota atómicamente su contraseña temporal invalidando sesiones y tokens previos. Entrega la contraseña en body.data.temporaryPassword con Cache-Control: no-store y rechaza con 409 USER_INACTIVE si está inactiva.',
  })
  @Header('Cache-Control', 'no-store')
  @ApiParam({
    name: 'id',
    type: String,
    description: 'Identificador único del usuario (UUID v4)',
    example: 'f8d3848b-d113-49cd-a5d6-8c4d5865dec9',
  })
  @ApiOkResponse({
    description:
      'El usuario ha sido desbloqueado y su contraseña temporal ha sido rotada exitosamente (body.data.temporaryPassword).',
    schema: buildStandardSuccessSchema({
      status: { type: 'string', example: 'success' },
      message: {
        type: 'string',
        example:
          'Usuario desbloqueado y contraseña temporal generada exitosamente',
      },
      data: USER_RESPONSE_ITEM_SCHEMA,
      temporaryPassword: {
        type: 'string',
        example: '<TEMPORARY_PASSWORD_GENERATED_ONCE>',
      },
    }),
  })
  @ApiBadRequestResponse({
    description: 'Solicitud incorrecta: ID de usuario (UUID v4) inválido.',
    schema: buildStandardErrorSchema(
      'BAD_REQUEST',
      'Validation failed (uuid is expected)',
    ),
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado: Token de acceso no válido o no enviado.',
    schema: buildStandardErrorSchema('UNAUTHORIZED', 'Unauthorized'),
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: Se requiere rol ADMIN o SUPERADMIN y respetar la jerarquía.',
    schema: buildStandardErrorSchema(
      'FORBIDDEN',
      'Operación denegada: No posees privilegios para modificar una cuenta SUPERADMIN.',
    ),
  })
  @ApiNotFoundResponse({
    description:
      'No encontrado: El usuario especificado no existe o fue eliminado.',
    schema: buildStandardErrorSchema('NOT_FOUND', 'Usuario no encontrado'),
  })
  @ApiConflictResponse({
    description:
      'Conflicto: No se puede desbloquear o restablecer una cuenta inactiva (USER_INACTIVE).',
    schema: buildStandardErrorSchema(
      'USER_INACTIVE',
      'Operación rechazada: No se puede desbloquear o restablecer una cuenta inactiva.',
    ),
  })
  @Patch(':id/unlock-and-reset-password')
  async unlockAndResetPassword(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<UserTemporaryPasswordResponseDto> {
    const { user, temporaryPassword } =
      await this.usersService.unlockAndResetPassword(id, req.user);
    const serializedUser = plainToInstance(UserResponseDto, user, {
      excludeExtraneousValues: true,
    });
    return {
      status: 'success',
      message:
        'Usuario desbloqueado y contraseña temporal generada exitosamente',
      data: serializedUser,
      temporaryPassword,
    };
  }
}
