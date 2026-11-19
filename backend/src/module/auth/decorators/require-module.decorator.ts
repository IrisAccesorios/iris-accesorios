import { SetMetadata } from '@nestjs/common';
import { ModuleCode } from '../../users/enums/module-code.enum';

export const REQUIRE_MODULE_KEY = 'require_module';
export const RequireModule = (...modules: (ModuleCode | string)[]) =>
  SetMetadata(REQUIRE_MODULE_KEY, modules);
