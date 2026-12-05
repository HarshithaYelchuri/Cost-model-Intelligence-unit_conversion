from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy.orm import DeclarativeBase
from app.config import settings

#fetches the database url hostname password and all from settings and connects to database
engine = create_async_engine(
    settings.DATABASE_URL,
    echo=settings.LOG_SQL,
    future=True,
    # hosted Postgres (e.g. Supabase pooler) drops idle connections; test before use and recycle old ones
    pool_pre_ping=True,
    pool_recycle=300,
)

AsyncSessionLocal = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
#why expire_on_commit=false--may be the fastapi should return the object after the commit

class Base(DeclarativeBase):
    pass


async def get_db() -> AsyncSession:
    #creates a session 
    async with AsyncSessionLocal() as session:
        try:
            #here is the database session use it 
            yield session
            await session.commit()
        except Exception:
            #if something goes wrong undo the transaction
            await session.rollback()
            #re raises the error so api could know what went wrong
            raise
        finally:
            #close database connection
            await session.close()
