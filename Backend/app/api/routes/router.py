from fastapi import APIRouter
from app.api.routes import auth, users, vendors, contracts, contracts_azure, products, ingredients, cost_models, cost_model_validation, ingredient_lines, manufacturing_lines, validations, dashboard, analytics, system, search, connectors

api_router = APIRouter()

api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(vendors.router)
api_router.include_router(contracts.router)
api_router.include_router(contracts_azure.router)
api_router.include_router(products.router)
api_router.include_router(ingredients.router)
api_router.include_router(cost_models.router)
api_router.include_router(cost_model_validation.router)
api_router.include_router(ingredient_lines.router)
api_router.include_router(manufacturing_lines.router)
api_router.include_router(validations.router)
api_router.include_router(dashboard.router)
api_router.include_router(analytics.router)
api_router.include_router(system.router)
api_router.include_router(search.router)
api_router.include_router(connectors.router)
