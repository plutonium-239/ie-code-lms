from mangum import Mangum

from app.logging import logger
from app.main import app

logger.debug("Initializing Mangum Lambda handler")
handler = Mangum(app, lifespan="off")
logger.success("Mangum Lambda handler initialized successfully")
