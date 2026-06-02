import os
import sqlite3
from dotenv import load_dotenv

# Load environmental variables
load_dotenv()

# Determine PROJECT_ROOT and Database Path
PROJECT_ROOT = os.getenv("PROJECT_ROOT", "./data")
# Normalize path (relative to AINovel root, which we assume is the parent directory of backend or current workdir)
# In production or development, env points to the directory where DB resides.
# Let's ensure parent directory of DB exists.
DB_DIR = os.path.abspath(PROJECT_ROOT)
DB_PATH = os.path.join(DB_DIR, "app.db")

def get_db_connection() -> sqlite3.Connection:
    """Creates a new sqlite3 connection with WAL mode and check_same_thread=False."""
    # Ensure the parent directory of the DB exists
    os.makedirs(DB_DIR, exist_ok=True)
    
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    # Enable WAL mode for concurrency and performance
    conn.execute("PRAGMA journal_mode=WAL;")
    # Return rows as dictionaries/sqlite3.Row objects
    conn.row_factory = sqlite3.Row
    return conn

def get_db_path():
    """Returns the absolute path to the database file."""
    return DB_PATH

def init_db():
    """Initializes the database schema by executing schema.sql."""
    db_path = get_db_path()
    import os
    schema_path = os.path.join(os.path.dirname(__file__), "schema.sql")
    with open(schema_path, "r", encoding="utf-8") as f:
        schema_sql = f.read()
    conn = get_db_connection()
    try:
        conn.executescript(schema_sql)
        conn.commit()
    finally:
        conn.close()

def get_db():
    """
    FastAPI dependency yielding a db connection.
    Yields the connection, then closes it.
    """
    db = get_db_connection()
    try:
        yield db
    finally:
        db.close()
