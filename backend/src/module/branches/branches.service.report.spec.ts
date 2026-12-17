import { BranchesService } from './branches.service';
import { Branch } from './entities/branch.entity';
import { BranchAudit } from './entities/branch-audit.entity';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';

describe('Reporte alpha: administración y retiro en sucursales', () => {
  const original = {
    id: '3dba5d0b-9300-46c5-a688-858efc1fef12',
    code: 'SUC-01',
    name: 'Principal',
    address: 'Calle Uno',
    phone: null,
    departmentId: 1,
    districtId: 10,
    isActive: true,
    allowsPickup: true,
  };
  let branchRepository: any;
  let departmentRepository: any;
  let districtRepository: any;
  let transactionManager: any;
  let service: BranchesService;

  beforeEach(() => {
    transactionManager = {
      findOne: jest.fn(async () => ({ ...original })),
      create: jest.fn((_entity, attributes) => attributes),
      save: jest.fn(async (_entity, attributes) => ({
        ...attributes,
        id: attributes.id || original.id,
      })),
    };
    branchRepository = {
      create: jest.fn((attributes) => attributes),
      findOne: jest.fn(async () => null),
      find: jest.fn(async () => []),
      manager: { transaction: jest.fn(async (fn) => fn(transactionManager)) },
    };
    departmentRepository = {
      findOne: jest.fn(async () => ({ id: 1, isActive: true })),
    };
    districtRepository = {
      findOne: jest.fn(async () => ({
        id: 10,
        departmentId: 1,
        isActive: true,
      })),
    };
    service = new BranchesService(
      branchRepository,
      departmentRepository,
      districtRepository,
    );
  });

  it('permite suspender el retiro sin desactivar la sucursal y audita al autor', async () => {
    const updated = await service.updateAdmin(
      original.id,
      { allowsPickup: false },
      'actor-1',
    );
    expect(updated.allowsPickup).toBe(false);
    expect(updated.isActive).toBe(true);
    expect(transactionManager.findOne).toHaveBeenCalledWith(Branch, {
      where: { id: original.id },
      lock: { mode: 'pessimistic_write' },
    });
    const audit = transactionManager.save.mock.calls.find(
      ([entity]) => entity === BranchAudit,
    );
    expect(audit?.[1]).toEqual(
      expect.objectContaining({
        actorId: 'actor-1',
        action: 'UPDATE',
        previousState: expect.objectContaining({ allowsPickup: true }),
        newState: expect.objectContaining({ allowsPickup: false }),
      }),
    );
  });

  it('rechaza activar retiro si no hay dirección final válida', async () => {
    await expect(
      service.updateAdmin(
        original.id,
        {
          address: '',
          allowsPickup: true,
        },
        'actor-1',
      ),
    ).rejects.toMatchObject({
      status: 400,
      response: expect.objectContaining({ code: 'PICKUP_ADDRESS_REQUIRED' }),
    });
    expect(transactionManager.save).not.toHaveBeenCalled();
  });

  it('valida la combinación geográfica resultante tras el PATCH', async () => {
    districtRepository.findOne.mockResolvedValue({
      id: 20,
      departmentId: 2,
      isActive: true,
    });
    await expect(
      service.updateAdmin(original.id, { districtId: 20 }, 'actor-1'),
    ).rejects.toMatchObject({
      status: 400,
      response: expect.objectContaining({ code: 'INVALID_LOCATION' }),
    });
    expect(transactionManager.save).not.toHaveBeenCalled();
  });

  it('rechaza código duplicado en la creación con 409', async () => {
    branchRepository.findOne.mockResolvedValue(original);
    await expect(
      service.createAdmin(
        {
          code: 'suc-01',
          name: 'Otra sucursal',
          address: 'Calle Dos',
          departmentId: 1,
          districtId: 10,
          allowsPickup: true,
        },
        'actor-1',
      ),
    ).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({ code: 'BRANCH_CODE_DUPLICATE' }),
    });
    expect(transactionManager.save).not.toHaveBeenCalled();
  });

  it('responde 400 si intentan borrar un flag requerido enviando null', async () => {
    await expect(
      service.updateAdmin(
        original.id,
        {
          allowsPickup: null,
        } as unknown as UpdateBranchDto,
        'actor-1',
      ),
    ).rejects.toMatchObject({
      status: 400,
      response: expect.objectContaining({ code: 'INVALID_BRANCH_FIELD' }),
    });
  });

  it('filtra por flags en el listado ERP sin esconder las sucursales inactivas', async () => {
    await service.findAllAdmin({ isActive: false, allowsPickup: true });
    expect(branchRepository.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { isActive: false, allowsPickup: true },
      }),
    );
  });
});
