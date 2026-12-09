import Joi, { ObjectSchema } from 'joi';

export const validationSchema: ObjectSchema<Record<string, unknown>> =
  Joi.object({
    NODE_ENV: Joi.string()
      .valid('development', 'production', 'test')
      .default('development'),

    APP_NAME: Joi.string().default('Nest App'),

    PORT: Joi.number().default(3000),

    DATABASE_URL: Joi.string().uri().required().messages({
      'string.empty': 'DATABASE_URL cannot be empty',
      'any.required': 'DATABASE_URL is required',
    }),

    JWT_SECRET: Joi.string()
      .required()
      .when('NODE_ENV', {
        is: 'production',
        // the example file's placeholder is long enough to pass on length alone
        then: Joi.string()
          .min(32)
          .pattern(/change-?me|example|secret-here/i, {
            invert: true,
          }),
      })
      .messages({
        'string.min': 'JWT_SECRET needs at least 32 characters in production',
        'string.pattern.invert.base':
          'JWT_SECRET is still a placeholder: generate a random one',
        'string.empty': 'JWT_SECRET cannot be empty',
        'any.required': 'JWT_SECRET is required',
      }),

    JWT_EXPIRES_IN: Joi.string().default('1d'),

    // optional: seals stored secrets; JWT_SECRET is used when it is missing
    DATA_KEY: Joi.string().min(32).allow(''),

    // the CORS origin; guessing it in production would only break or widen it
    FRONTEND_URL: Joi.string()
      .uri()
      .when('NODE_ENV', { is: 'production', then: Joi.required() }),

    // hosts with throwaway disks lose local uploads, so production needs these
    CLOUDINARY_CLOUD_NAME: Joi.string().allow(''),
    CLOUDINARY_API_KEY: Joi.string().allow(''),
    CLOUDINARY_API_SECRET: Joi.string().allow(''),
  }).and(
    'CLOUDINARY_CLOUD_NAME',
    'CLOUDINARY_API_KEY',
    'CLOUDINARY_API_SECRET',
  );
