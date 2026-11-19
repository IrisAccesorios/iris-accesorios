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
  ApiUnprocessableEntityResponse,
  ApiOperation,
} from '@nestjs/swagger';

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERADMIN')
  @ApiOperation({
    summary: 'Crear un nuevo usuario e invitar por correo',
    description:
      'Crea un nuevo usuario administrativo en el sistema con un conjunto de roles y permisos de módulo, generando una invitación de un solo uso por correo electrónico mediante MailService sin exponer contraseñas.',
  })
  @Post()
  @ApiCreatedResponse({
    description:
      'El usuario ha sido creado exitosamente y se ha enviado la invitación por correo electrónico.',
    schema: {
      type: 'object',
      properties: {
        status: { type: 'string', example: 'success' },
        message: {
          type: 'string',
          example:
            'Usuario creado exitosamente. Se ha enviado una invitación por correo electrónico para configurar su acceso.',
        },
        data: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              example: 'f8d3848b-d113-49cd-a5d6-8c4d5865dec9',
            },
            firstName: { type: 'string', example: 'Juan' },
            lastName: { type: 'string', example: 'Pérez' },
            email: { type: 'string', example: 'juan.perez@ecommerce.local' },
            isActive: { type: 'boolean', example: true },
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
              example: '2026-07-22T21:29:03.000Z',
            },
            updatedAt: {
              type: 'string',
              format: 'date-time',
              example: '2026-07-22T21:29:03.000Z',
            },
            roles: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: {
                    type: 'string',
                    example: 'b3b16384-c113-49cd-b5d6-8c4d5865dec2',
                  },
                  name: { type: 'string', example: 'CLIENTE' },
                  description: {
                    type: 'string',
                    example: 'Cliente de la tienda',
                  },
                },
              },
            },
          },
        },
        invitationSent: { type: 'boolean', example: true },
      },
    },
  })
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
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: El usuario no cuenta con el permiso users:create requerido.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 403 },
        message: { type: 'string', example: 'Forbidden resource' },
        error: { type: 'string', example: 'Forbidden' },
      },
    },
  })
  @ApiConflictResponse({
    description:
      'Conflicto: El correo electrónico especificado ya se encuentra registrado.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 409 },
        message: {
          type: 'string',
          example:
            'El correo electrónico "juan.perez@ecommerce.local" ya se encuentra registrado',
        },
        error: { type: 'string', example: 'Conflict' },
      },
    },
  })
  @ApiUnprocessableEntityResponse({
    description:
      'Entidad no procesable: Datos de entrada inválidos (errores de validación del DTO).',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 422 },
        message: {
          type: 'array',
          items: { type: 'string' },
          example: ['email must be an email', 'firstName should not be empty'],
        },
        error: { type: 'string', example: 'Unprocessable Entity' },
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Solicitud incorrecta: Datos malformados o parámetros de entrada no válidos.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 400 },
        message: { type: 'string', example: 'Código de módulo inválido' },
      },
    },
  })
  @ApiBody({
    type: CreateUserDto,
    description: 'Datos del nuevo usuario a crear',
  })
  async create(@Request() req: any, @Body() createUserDto: CreateUserDto) {
    const { user, invitationSent } =
      await this.usersService.create(createUserDto, req.user);
    const serializedUser = plainToInstance(UserResponseDto, user, {
      excludeExtraneousValues: true,
    });
    return {
      status: 'success',
      message:
        'Usuario creado exitosamente. Se ha enviado una invitación por correo electrónico para configurar su acceso.',
      data: serializedUser,
      invitationSent,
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
    description: 'Cantidad de elementos por página',
    example: 10,
  })
  @ApiQuery({
    name: 'search',
    required: false,
    type: String,
    description:
      'Término de búsqueda parcial sobre first_name, last_name o email (case-insensitive)',
  })
  @ApiQuery({
    name: 'email',
    required: false,
    type: String,
    description: 'Búsqueda parcial/coincidencia sobre email usando ILIKE',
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
    schema: {
      type: 'object',
      properties: {
        status: { type: 'string', example: 'success' },
        message: { type: 'string', example: 'Usuarios obtenidos exitosamente' },
        data: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: {
                type: 'string',
                example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec9',
              },
              firstName: { type: 'string', example: 'Super' },
              lastName: { type: 'string', example: 'Admin' },
              email: { type: 'string', example: 'superadmin@ecommerce.local' },
              isActive: { type: 'boolean', example: true },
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
                    name: { type: 'string', example: 'SUPERADMIN' },
                    description: {
                      type: 'string',
                      example: 'Super Administrador del Sistema',
                    },
                  },
                },
              },
            },
          },
        },
        meta: {
          type: 'object',
          properties: {
            total: { type: 'integer', example: 1 },
            page: { type: 'integer', example: 1 },
            limit: { type: 'integer', example: 10 },
            totalPages: { type: 'integer', example: 1 },
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    description:
      'No autorizado: Token de acceso no válido o no enviado en el encabezado Authorization.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 401 },
        message: { type: 'string', example: 'Unauthorized' },
      },
    },
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: El usuario no cuenta con el permiso users:read requerido.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 403 },
        message: { type: 'string', example: 'Forbidden resource' },
        error: { type: 'string', example: 'Forbidden' },
      },
    },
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
    schema: {
      type: 'object',
      properties: {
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
                example: 'Visualización de métricas generales y KPIs',
              },
            },
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado - Token JWT ausente o inválido.',
  })
  @ApiForbiddenResponse({
    description: 'Permisos insuficientes para consultar el catálogo.',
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
    schema: {
      type: 'object',
      properties: {
        status: { type: 'string', example: 'success' },
        message: { type: 'string', example: 'Usuario obtenido exitosamente' },
        data: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec9',
            },
            firstName: { type: 'string', example: 'Super' },
            lastName: { type: 'string', example: 'Admin' },
            email: { type: 'string', example: 'superadmin@ecommerce.local' },
            isActive: { type: 'boolean', example: true },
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
                  name: { type: 'string', example: 'SUPERADMIN' },
                  description: {
                    type: 'string',
                    example: 'Super Administrador del Sistema',
                  },
                },
              },
            },
            permissions: {
              type: 'array',
              items: { type: 'string' },
              example: ['users:read', 'users:create', 'products:read'],
            },
          },
        },
      },
    },
  })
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
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: El usuario no cuenta con el permiso users:read requerido.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 403 },
        message: { type: 'string', example: 'Forbidden resource' },
        error: { type: 'string', example: 'Forbidden' },
      },
    },
  })
  @ApiNotFoundResponse({
    description:
      'No encontrado: El usuario especificado no existe o ha sido eliminado lógicamente (soft deleted).',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 404 },
        message: {
          type: 'string',
          example:
            'Usuario con ID d3b07384-d113-49cd-a5d6-8c4d5865dec9 no encontrado o inactivo',
        },
        error: { type: 'string', example: 'Not Found' },
      },
    },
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
    schema: {
      type: 'object',
      properties: {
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
                    example: 'Visualización de métricas generales y KPIs',
                  },
                  enabled: { type: 'boolean', example: true },
                },
              },
            },
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado - Token JWT ausente o inválido.',
  })
  @ApiForbiddenResponse({
    description:
      'Permisos insuficientes para consultar permisos de usuario.',
  })
  @ApiNotFoundResponse({
    description: 'Usuario no encontrado o dado de baja.',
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
    schema: {
      type: 'object',
      properties: {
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
                    example: 'Visualización de métricas generales y KPIs',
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
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Payload inválido o código de módulo desconocido.',
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado - Token JWT ausente o inválido.',
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: se requiere rol ADMIN o SUPERADMIN, o se intentó modificar una cuenta privilegiada.',
  })
  @ApiNotFoundResponse({
    description: 'Usuario no encontrado o inactivo.',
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
    schema: {
      type: 'object',
      properties: {
        status: { type: 'string', example: 'success' },
        message: {
          type: 'string',
          example: 'Usuario actualizado exitosamente',
        },
        data: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec9',
            },
            firstName: { type: 'string', example: 'Super' },
            lastName: { type: 'string', example: 'Modificado' },
            email: {
              type: 'string',
              example: 'superadmin.modificado@ecommerce.local',
            },
            isActive: { type: 'boolean', example: true },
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
              example: '2026-07-22T22:04:00.000Z',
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
                  name: { type: 'string', example: 'SUPERADMIN' },
                  description: {
                    type: 'string',
                    example: 'Super Administrador del Sistema',
                  },
                },
              },
            },
          },
        },
      },
    },
  })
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
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: El usuario no cuenta con el permiso users:update requerido.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 403 },
        message: { type: 'string', example: 'Forbidden resource' },
        error: { type: 'string', example: 'Forbidden' },
      },
    },
  })
  @ApiNotFoundResponse({
    description:
      'No encontrado: El usuario a editar o alguno de los roles especificados no existen.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 404 },
        message: {
          type: 'string',
          example: 'Usuario no encontrado o inactivo',
        },
        error: { type: 'string', example: 'Not Found' },
      },
    },
  })
  @ApiConflictResponse({
    description:
      'Conflicto: El correo electrónico ya se encuentra registrado por otro usuario, o la operación intenta desactivar/remover el rol SUPERADMIN del último administrador activo.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 409 },
        message: {
          type: 'string',
          example:
            'No se puede desactivar al último administrador SUPERADMIN activo',
        },
        error: { type: 'string', example: 'Conflict' },
      },
    },
  })
  @ApiUnprocessableEntityResponse({
    description:
      'Entidad no procesable: Formato de datos de entrada inválidos (errores de validación del DTO).',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 422 },
        message: {
          type: 'array',
          items: { type: 'string' },
          example: ['email must be an email'],
        },
        error: { type: 'string', example: 'Unprocessable Entity' },
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Solicitud incorrecta: Datos malformados o parámetros de entrada no válidos.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 400 },
        message: { type: 'string', example: 'Código de módulo inválido' },
      },
    },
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
    schema: {
      type: 'object',
      properties: {
        status: { type: 'string', example: 'success' },
        message: { type: 'string', example: 'Roles asignados exitosamente' },
        data: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec9',
            },
            firstName: { type: 'string', example: 'Juan' },
            lastName: { type: 'string', example: 'Pérez' },
            email: { type: 'string', example: 'juan.perez@ecommerce.local' },
            isActive: { type: 'boolean', example: true },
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
              example: '2026-07-22T22:15:00.000Z',
            },
            roles: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: {
                    type: 'string',
                    example: 'b3b16384-c113-49cd-b5d6-8c4d5865dec2',
                  },
                  name: { type: 'string', example: 'CLIENTE' },
                  description: {
                    type: 'string',
                    example: 'Cliente de la tienda',
                  },
                },
              },
            },
            permissions: {
              type: 'array',
              items: { type: 'string' },
              example: ['products:read', 'orders:create'],
            },
          },
        },
      },
    },
  })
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
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: El usuario no cuenta con el permiso users:assign-roles requerido.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 403 },
        message: { type: 'string', example: 'Forbidden resource' },
        error: { type: 'string', example: 'Forbidden' },
      },
    },
  })
  @ApiNotFoundResponse({
    description:
      'No encontrado: El usuario o alguno de los roles provistos en la lista no existen.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 404 },
        message: { type: 'string', example: 'Usuario no encontrado' },
        error: { type: 'string', example: 'Not Found' },
      },
    },
  })
  @ApiConflictResponse({
    description:
      'Conflicto: La operación violaría la regla del último SUPERADMIN activo, dejando al sistema sin administradores.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 409 },
        message: {
          type: 'string',
          example:
            'No se puede remover el rol de SUPERADMIN al único administrador activo',
        },
        error: { type: 'string', example: 'Conflict' },
      },
    },
  })
  @ApiUnprocessableEntityResponse({
    description:
      'Entidad no procesable: Formato de datos de entrada inválidos (errores de validación del DTO).',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 422 },
        message: {
          type: 'array',
          items: { type: 'string' },
          example: ['roleIds must be an array'],
        },
        error: { type: 'string', example: 'Unprocessable Entity' },
      },
    },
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
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 401 },
        message: { type: 'string', example: 'Unauthorized' },
      },
    },
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: El usuario no cuenta con el permiso users:delete requerido.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 403 },
        message: { type: 'string', example: 'Forbidden resource' },
        error: { type: 'string', example: 'Forbidden' },
      },
    },
  })
  @ApiNotFoundResponse({
    description: 'No encontrado: El usuario especificado no existe.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 404 },
        message: {
          type: 'string',
          example:
            'Usuario con ID d3b07384-d113-49cd-a5d6-8c4d5865dec9 no encontrado',
        },
        error: { type: 'string', example: 'Not Found' },
      },
    },
  })
  @ApiConflictResponse({
    description:
      'Conflicto: No se puede eliminar o desactivar al último administrador SUPERADMIN activo del sistema.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 409 },
        message: {
          type: 'string',
          example:
            'No se puede eliminar al único administrador SUPERADMIN activo',
        },
        error: { type: 'string', example: 'Conflict' },
      },
    },
  })
  async remove(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.usersService.remove(id, req.user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERADMIN')
  @ApiOperation({
    summary: 'Reenviar invitación de acceso o enlace seguro para el usuario',
    description:
      'Genera un nuevo enlace de invitación de acceso de un solo uso y lo envía de forma segura por correo electrónico sin exponer contraseñas en claro ni alterar el estado de bloqueo administrativo.',
  })
  @Post([':id/resend-invitation', ':id/generate-temporary-password'])
  @ApiParam({
    name: 'id',
    type: String,
    description: 'Identificador único del usuario (UUID v4)',
    example: 'f8d3848b-d113-49cd-a5d6-8c4d5865dec9',
  })
  @ApiOkResponse({
    description:
      'La invitación de acceso ha sido enviada exitosamente por correo electrónico.',
    schema: {
      type: 'object',
      properties: {
        status: { type: 'string', example: 'success' },
        message: {
          type: 'string',
          example:
            'Invitación de acceso enviada exitosamente por correo electrónico',
        },
        invitationSent: { type: 'boolean', example: true },
      },
    },
  })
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
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: El usuario no cuenta con el permiso users:update requerido.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 403 },
        message: { type: 'string', example: 'Forbidden resource' },
        error: { type: 'string', example: 'Forbidden' },
      },
    },
  })
  @ApiNotFoundResponse({
    description:
      'No encontrado: El usuario especificado no existe en la base de datos.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 404 },
        message: { type: 'string', example: 'Usuario no encontrado' },
        error: { type: 'string', example: 'Not Found' },
      },
    },
  })
  async generateTemporaryPassword(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const { invitationSent } =
      await this.usersService.generateTemporaryPassword(id, req.user);
    return {
      status: 'success',
      message:
        'Invitación de acceso enviada exitosamente por correo electrónico',
      invitationSent,
    };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERADMIN')
  @ApiOperation({
    summary: 'Desbloquear un usuario bloqueado',
    description:
      'Desbloquea una cuenta de usuario que ha sido bloqueada debido a intentos fallidos de inicio de sesión, reiniciando su contador de intentos, expirando su bloqueo y asegurando que esté activo.',
  })
  @ApiParam({
    name: 'id',
    type: String,
    description: 'Identificador único del usuario (UUID v4)',
    example: 'f8d3848b-d113-49cd-a5d6-8c4d5865dec9',
  })
  @ApiOkResponse({
    description: 'El usuario ha sido desbloqueado exitosamente.',
    schema: {
      type: 'object',
      properties: {
        status: { type: 'string', example: 'success' },
        message: {
          type: 'string',
          example: 'Usuario desbloqueado exitosamente',
        },
        data: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              example: 'f8d3848b-d113-49cd-a5d6-8c4d5865dec9',
            },
            firstName: { type: 'string', example: 'Juan' },
            lastName: { type: 'string', example: 'Pérez' },
            email: { type: 'string', example: 'juan.perez@ecommerce.local' },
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
              example: '2026-07-22T21:29:03.000Z',
            },
            updatedAt: {
              type: 'string',
              format: 'date-time',
              example: '2026-07-22T21:29:03.000Z',
            },
            roles: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: {
                    type: 'string',
                    example: 'b3b16384-c113-49cd-b5d6-8c4d5865dec2',
                  },
                  name: { type: 'string', example: 'CLIENTE' },
                  description: {
                    type: 'string',
                    example: 'Cliente de la tienda',
                  },
                },
              },
            },
          },
        },
      },
    },
  })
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
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: El usuario no cuenta con el permiso users:update requerido.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 403 },
        message: { type: 'string', example: 'Forbidden resource' },
        error: { type: 'string', example: 'Forbidden' },
      },
    },
  })
  @ApiNotFoundResponse({
    description:
      'No encontrado: El usuario especificado no existe en la base de datos.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 404 },
        message: { type: 'string', example: 'Usuario no encontrado' },
        error: { type: 'string', example: 'Not Found' },
      },
    },
  })
  @Patch(':id/unlock')
  async unlockUser(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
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
    summary: 'Desbloquear un usuario y restablecer su contraseña',
    description:
      'Desbloquea la cuenta del usuario reiniciando sus contadores de bloqueo, lo activa si estaba inactivo y genera de forma atómica una contraseña temporal.',
  })
  @ApiParam({
    name: 'id',
    type: String,
    description: 'Identificador único del usuario (UUID v4)',
    example: 'f8d3848b-d113-49cd-a5d6-8c4d5865dec9',
  })
  @ApiOkResponse({
    description:
      'El usuario ha sido desbloqueado y su contraseña ha sido restablecida exitosamente.',
    schema: {
      type: 'object',
      properties: {
        status: { type: 'string', example: 'success' },
        message: {
          type: 'string',
          example:
            'Usuario desbloqueado y contraseña restablecida exitosamente',
        },
        data: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              example: 'f8d3848b-d113-49cd-a5d6-8c4d5865dec9',
            },
            firstName: { type: 'string', example: 'Juan' },
            lastName: { type: 'string', example: 'Pérez' },
            email: { type: 'string', example: 'juan.perez@ecommerce.local' },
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
              example: '2026-07-22T21:29:03.000Z',
            },
            updatedAt: {
              type: 'string',
              format: 'date-time',
              example: '2026-07-22T21:29:03.000Z',
            },
            roles: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: {
                    type: 'string',
                    example: 'b3b16384-c113-49cd-b5d6-8c4d5865dec2',
                  },
                  name: { type: 'string', example: 'CLIENTE' },
                  description: {
                    type: 'string',
                    example: 'Cliente de la tienda',
                  },
                },
              },
            },
          },
        },
        invitationSent: { type: 'boolean', example: true },
      },
    },
  })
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
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: El usuario no cuenta con el permiso users:update requerido.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 403 },
        message: { type: 'string', example: 'Forbidden resource' },
        error: { type: 'string', example: 'Forbidden' },
      },
    },
  })
  @ApiNotFoundResponse({
    description:
      'No encontrado: El usuario especificado no existe en la base de datos.',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'integer', example: 404 },
        message: { type: 'string', example: 'Usuario no encontrado' },
        error: { type: 'string', example: 'Not Found' },
      },
    },
  })
  @Patch(':id/unlock-and-reset-password')
  async unlockAndResetPassword(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const { user, invitationSent } =
      await this.usersService.unlockAndResetPassword(id, req.user);
    const serializedUser = plainToInstance(UserResponseDto, user, {
      excludeExtraneousValues: true,
    });
    return {
      status: 'success',
      message:
        'Usuario desbloqueado y enlace de restablecimiento enviado exitosamente por correo electrónico',
      data: serializedUser,
      invitationSent,
    };
  }
}
