import {
  build,
  BuildedInput,
  bundleStrict,
  bundleInputs,
  untouchForm,
} from "$reflector/reflector.svelte";
import { validateInputs } from "$lib/sanitizers/validateFormats";
import type {
  ENUM_PROGRAM_ENTITY_UNIT,
  ENUM_PROGRAM_ENTITY_ICON,
  ENUM_CREATE_PROGRAM_UNIT,
  ENUM_CREATE_PROGRAM_KIND,
  ENUM_CREATE_PROGRAM_ICON,
} from "$reflector/enums";
import { PUBLIC_ENVIRONMENT } from "$env/static/public";
const isEmpty = PUBLIC_ENVIRONMENT !== "DEV";

export interface ProgramResInterface {
  id: string;
  unit?: ENUM_PROGRAM_ENTITY_UNIT | null;
  icon?: ENUM_PROGRAM_ENTITY_ICON;
}
export class ProgramRes {
  id: BuildedInput<string>;
  unit?: BuildedInput<ENUM_PROGRAM_ENTITY_UNIT | null>;
  icon?: BuildedInput<ENUM_PROGRAM_ENTITY_ICON>;

  constructor(params?: {
    data?: ProgramResInterface | undefined;
    empty?: boolean;
  }) {
    this.id = build({
      key: params?.data?.id,
      placeholder: "",
      example: params?.empty || isEmpty ? "" : "",
      required: true,
      validator: validateInputs.emptyString,
    });
    if (params?.data?.unit !== undefined)
      this.unit = build<ENUM_PROGRAM_ENTITY_UNIT | null>({
        key: params?.data?.unit ?? null,
        placeholder: "UNIT",
        example: null,
        required: false,
        nullable: true,
      });
    if (params?.data?.icon !== undefined)
      this.icon = build({
        key: params?.data?.icon,
        placeholder: "STAR",
        example: "STAR",
        required: false,
      });
  }

  hydrate(data: Partial<ProgramResInterface>): void {
    if (data.id !== undefined) this.id.hydrate(data.id as never);
    if (data.unit !== undefined) {
      if (this.unit) this.unit.hydrate(data.unit as never);
      else
        this.unit = build<ENUM_PROGRAM_ENTITY_UNIT | null>({
          key: data.unit ?? null,
          placeholder: "UNIT",
          example: null,
          required: false,
          nullable: true,
        });
    }
    if (data.icon !== undefined) {
      if (this.icon) this.icon.hydrate(data.icon as never);
      else
        this.icon = build({
          key: data.icon,
          placeholder: "STAR",
          example: "STAR",
          required: false,
        });
    }
  }

  reset(): void {
    this.hydrate(
      new ProgramRes({ empty: true }).bundle() as Partial<ProgramResInterface>,
    );
    untouchForm(this);
  }

  bundle() {
    return bundleStrict({
      id: this.id?.value,
      unit: this.unit?.value,
      icon: this.icon?.value,
    });
  }
}

export interface CreateProgramDtoInterface {
  name: string;
  unit?: ENUM_CREATE_PROGRAM_UNIT | null;
  kind: ENUM_CREATE_PROGRAM_KIND | null;
  icon?: ENUM_CREATE_PROGRAM_ICON;
}
export class CreateProgramDto {
  name: BuildedInput<string>;
  unit: BuildedInput<ENUM_CREATE_PROGRAM_UNIT | null | undefined>;
  kind: BuildedInput<ENUM_CREATE_PROGRAM_KIND | null>;
  icon?: BuildedInput<ENUM_CREATE_PROGRAM_ICON>;

  constructor(params?: {
    data?: CreateProgramDtoInterface | undefined;
    empty?: boolean;
  }) {
    this.name = build({
      key: params?.data?.name,
      placeholder: "",
      example: params?.empty || isEmpty ? "" : "",
      required: true,
      validator: validateInputs.emptyString,
    });
    this.unit = build<ENUM_CREATE_PROGRAM_UNIT | null | undefined>({
      key: params?.data?.unit,
      placeholder: "UNIT",
      example: undefined,
      required: false,
      nullable: true,
    });
    this.kind = build<ENUM_CREATE_PROGRAM_KIND | null>({
      key: params?.data?.kind ?? null,
      placeholder: "FOOD",
      example: null,
      required: true,
      nullable: true,
    });
    this.icon = build({
      key: params?.data?.icon,
      placeholder: "STAR",
      example: "STAR",
      required: false,
    });
  }

  hydrate(data: Partial<CreateProgramDtoInterface>): void {
    if (data.name !== undefined) this.name.hydrate(data.name as never);
    if (data.unit !== undefined) this.unit.hydrate(data.unit as never);
    if (data.kind !== undefined) this.kind.hydrate(data.kind as never);
    if (data.icon !== undefined) this.icon?.hydrate(data.icon as never);
  }

  reset(): void {
    this.hydrate(
      new CreateProgramDto({
        empty: true,
      }).bundle() as Partial<CreateProgramDtoInterface>,
    );
    this.unit.value = undefined;
    untouchForm(this);
  }

  bundle() {
    return bundleInputs({
      name: this.name,
      unit: this.unit,
      kind: this.kind,
      icon: this.icon,
    });
  }
}
