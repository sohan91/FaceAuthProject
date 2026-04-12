from fastapi import FastAPI, Depends, HTTPException, Header
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session
from pydantic import BaseModel
import httpx

import models
from database import engine, get_db

models.Base.metadata.create_all(bind=engine)

app = FastAPI(title="FaceLogin Todo App")

from fastapi.responses import RedirectResponse

# Serve the frontend
app.mount("/static", StaticFiles(directory="static"), name="static")

@app.get("/")
def read_root():
    return RedirectResponse(url="/static/index.html")

class TodoCreate(BaseModel):
    title: str

class TodoUpdate(BaseModel):
    completed: bool

async def get_current_user(authorization: str = Header(None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Unauthorized")
    
    # Verify token with Central FaceAuth Server
    async with httpx.AsyncClient() as client:
        try:
            response = await client.get(
                "http://127.0.0.1:8000/api/v1/faces/me",
                headers={"Authorization": authorization}
            )
            if response.status_code != 200:
                raise HTTPException(status_code=401, detail="Token verification failed")
            user_data = response.json()
            return user_data
        except Exception as e:
            raise HTTPException(status_code=401, detail=f"SSO Server unreachable: {str(e)}")

@app.get("/api/todos")
def get_todos(user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    user_id = user["user_id"]
    todos = db.query(models.Todo).filter(models.Todo.user_id == user_id).all()
    return todos

@app.post("/api/todos")
def create_todo(todo: TodoCreate, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    db_todo = models.Todo(title=todo.title, user_id=user["user_id"])
    db.add(db_todo)
    db.commit()
    db.refresh(db_todo)
    return db_todo

@app.put("/api/todos/{todo_id}")
def update_todo(todo_id: int, todo_update: TodoUpdate, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    db_todo = db.query(models.Todo).filter(models.Todo.id == todo_id, models.Todo.user_id == user["user_id"]).first()
    if not db_todo:
        raise HTTPException(status_code=404, detail="Todo not found")
    db_todo.completed = todo_update.completed
    db.commit()
    return db_todo

@app.delete("/api/todos/{todo_id}")
def delete_todo(todo_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    db_todo = db.query(models.Todo).filter(models.Todo.id == todo_id, models.Todo.user_id == user["user_id"]).first()
    if not db_todo:
        raise HTTPException(status_code=404, detail="Todo not found")
    db.delete(db_todo)
    db.commit()
    return {"message": "Deleted"}
