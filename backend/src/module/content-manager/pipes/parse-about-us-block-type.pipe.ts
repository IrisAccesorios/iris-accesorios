import {
  PipeTransform,
  Injectable,
  BadRequestException,
  ArgumentMetadata,
} from '@nestjs/common';
import { AboutUsBlockType } from '../enums/about-us.enum';

@Injectable()
export class ParseAboutUsBlockTypePipe implements PipeTransform<
  string,
  AboutUsBlockType
> {
  transform(value: string, _metadata?: ArgumentMetadata): AboutUsBlockType {
    if (!value || typeof value !== 'string') {
      throw new BadRequestException(
        'Tipo de bloque inválido. Valores permitidos: HISTORY, MISSION, VISION',
      );
    }

    const normalized = value.trim().toUpperCase();
    const validValues = Object.values(AboutUsBlockType) as string[];

    if (!validValues.includes(normalized)) {
      throw new BadRequestException(
        'Tipo de bloque inválido. Valores permitidos: HISTORY, MISSION, VISION',
      );
    }

    return normalized as AboutUsBlockType;
  }
}
