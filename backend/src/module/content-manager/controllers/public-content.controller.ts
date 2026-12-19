import {
  Controller,
  Get,
  Param,
  Query,
  ParseUUIDPipe,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ContentMediaService } from '../services/content-media.service';
import { MediaAssetQueryDto } from '../dto/media-asset-query.dto';

@ApiTags('Content Manager - Público')
@Controller('public/content')
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
export class PublicContentController {
  constructor(private readonly contentMediaService: ContentMediaService) {}

  @Get('media')
  @ApiOperation({
    summary: 'Consultar catálogo público de recursos multimedia',
  })
  @ApiResponse({
    status: 200,
    description: 'Catálogo de recursos multimedia obtenido exitosamente.',
  })
  async findAll(@Query() query: MediaAssetQueryDto) {
    return this.contentMediaService.findAll(query);
  }

  @Get('media/:id')
  @ApiOperation({
    summary: 'Consultar detalle de un asset multimedia público por ID',
  })
  @ApiResponse({
    status: 200,
    description: 'Asset encontrado.',
  })
  @ApiResponse({
    status: 404,
    description: 'El asset solicitado no existe.',
  })
  async findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.contentMediaService.findById(id);
  }
}
