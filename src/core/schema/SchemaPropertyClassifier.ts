import { ArrayProp } from "../../props/array.property.js";
import { EnumProp } from "../../props/enum.property.js";
import { ObjectProp } from "../../props/object.property.js";
import { PrimitiveProp } from "../../props/primitive.property.js";
import { UnionProp } from "../../props/union.property.js";

import type { SchemaObject, ReferenceObject } from "../../types/open-api-spec.interface.js";
import type { FieldConfigs, ReflectorParamType } from "../../types/types.js";
import type { CodegenContext } from "../CodegenContext.js";
import { isReferenceObject, isPrimitiveEnumValues } from "../../helpers/helpers.js";
import { resolveFieldConfig } from "../config/FieldConfigs.js";

export type ClassifiedProp = PrimitiveProp | ArrayProp | ObjectProp | EnumProp | UnionProp;

export class SchemaPropertyClassifier {
  static classify(params: {
    key: string;
    value: ReferenceObject | SchemaObject;
    requireds: string[];
    fieldConfigs: FieldConfigs;
    schemaName: string;
    context: CodegenContext;
  }): ClassifiedProp | null {
    const { key, value, requireds, fieldConfigs, schemaName, context } = params;

    if (isReferenceObject(value) || !value?.type) {
      if (!isReferenceObject(value) && value.oneOf) {
        return new UnionProp({
          name: key,
          oneOf: value.oneOf,
          discriminator: value.discriminator,
          isRequired: requireds.includes(key),
          isNullable: value.nullable,
        });
      }
      if (!isReferenceObject(value) && value.additionalProperties) {
        return UnionProp.forMap({
          name: key,
          schemaObject: value,
          isRequired: requireds.includes(key),
          isNullable: value.nullable,
        });
      }
      return SchemaPropertyClassifier.classifyObject({ key, value, requireds });
    }

    const required = requireds.includes(key);
    const items = value.items;

    if (items && !isReferenceObject(items) && items.enum) {
      return new ArrayProp({
        name: key,
        required,
        schemaName,
        schemaObject: value,
        isParam: undefined,
        isEnum: true,
        isNullable: value.nullable,
        context,
      });
    }

    if (value.enum) {
      if (isPrimitiveEnumValues(value.enum)) {
        console.warn(
          `[reflector] Field '${schemaName}.${key}': enum=[${value.enum.join(",")}] looks like a TS primitive type (string/number/boolean), not a real enum. Ignoring 'enum' and treating as plain primitive. Fix the @ApiProperty/@ApiQuery in the back.`,
        );
      } else {
        return new EnumProp({
          enums: value.enum,
          name: key,
          required,
          isParam: undefined,
          isNullable: value.nullable,
          entityName: schemaName,
          context,
        });
      }
    }

    const config = resolveFieldConfig(fieldConfigs, { name: key, format: value.format });
    const validator = config?.validator;
    const sanitizer = config?.sanitizer;
    const customType = config?.type;
    const type = value.type as ReflectorParamType;

    if (type === "object") {
      if (value.additionalProperties) {
        return UnionProp.forMap({ name: key, schemaObject: value, isRequired: required, isNullable: value.nullable });
      }
      // `nullable: true` + `type: "object"` + `allOf: [$ref]` — shape que o Nest
      // emite para um ObjectType nullable. Sem isso a prop era descartada em silêncio.
      if (value.allOf) {
        return SchemaPropertyClassifier.classifyObject({ key, value, requireds });
      }

      return null;
    }

    if (type === "array") {
      return new ArrayProp({
        schemaObject: value,
        schemaName,
        name: key,
        required,
        isParam: undefined,
        isEnum: false,
        isNullable: value.nullable,
        context,
      });
    }

    return new PrimitiveProp({
      name: key,
      schemaObject: value,
      required,
      validator,
      sanitizer,
      customType,
      isParam: undefined,
      isNullable: value.nullable,
    });
  }

  private static classifyObject(params: {
    value: ReferenceObject | SchemaObject;
    key: string;
    requireds: string[];
  }): ObjectProp | null {
    const { value, key, requireds } = params;

    if ("allOf" in value) {
      const ref = value.allOf?.[0];
      const isRequired = requireds.includes(key);
      const nullable = !!value.nullable;

      if (ref && isReferenceObject(ref)) {
        return new ObjectProp({ name: key, referenceObject: ref, isRequired, isNullable: nullable });
      }
      return null;
    }

    if (isReferenceObject(value)) {
      return new ObjectProp({ name: key, referenceObject: value, isRequired: requireds.includes(key) });
    }

    return null;
  }
}
